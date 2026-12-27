/**
 * ASC (Apple Sound Chip) - 4-Voice Wavetable Synthesizer
 * WASM implementation for DEViLBOX
 *
 * Original implementation based on documented hardware behavior of the
 * Apple Sound Chip 344S0063 used in Macintosh computers (1987-1993).
 *
 * Synthesis method: 4-voice wavetable with phase accumulator.
 * Each voice reads from a 512-sample, 8-bit wavetable using a 9.15
 * fixed-point phase accumulator. The ASC chip runs at 22257 Hz (Mac
 * standard sample rate) and has two modes: FIFO (streaming) and
 * wavetable (synthesis). We implement the wavetable mode.
 *
 * For our MIDI synth, we extend to 8-voice polyphony with ADSR
 * envelopes (the original ASC relied on CPU-driven volume changes),
 * preset wavetables, and linear interpolation.
 *
 * A key can play up to four chip voices (the four the chip has), stacked
 * in unison, octaves or fifths, and the wave can change into a second
 * wave over time, as a program does by rewriting the chip's wave memory.
 *
 * 8 keys at once, MIDI-controlled.
 */

#include <emscripten/bind.h>
#include <cmath>
#include <cstring>
#include <algorithm>
#include <cstdint>

namespace devilbox {

// ============================================================================
// Constants
// ============================================================================
static constexpr int WAVETABLE_SIZE = 512;    // 9-bit address space
static constexpr int PHASE_FRAC_BITS = 15;    // 15-bit fractional phase
static constexpr int NUM_VOICES = 8;
static constexpr int NUM_PRESETS = 8;      // built-in programs
static constexpr int NUM_WAVES = 24;       // computed waves; the first eight belong to the programs
static constexpr int MAX_LAYERS = 4;       // chip voices one key can play: the chip has four
static constexpr int NUM_STACKS = 6;
// Semitones of each chip voice of a key above the key played
static constexpr int STACKS[NUM_STACKS][MAX_LAYERS] = {
    { 0, 0, 0, 0 },      // Unison
    { 0, 12, 0, 12 },    // Octave above
    { 0, -12, 0, -12 },  // Octave below
    { 0, 7, 12, 19 },    // Fifths
    { 0, 12, 19, 24 },   // Organ stops
    { 0, -12, 12, 24 },  // Octaves
};
// Share of the detune each chip voice of a key gets; the first stays in tune
static constexpr float LAYER_DETUNE[MAX_LAYERS] = { 0.0f, 1.0f, -1.0f, 0.5f };
static constexpr float PI = 3.14159265358979323846f;

// ============================================================================
// ADSR envelope (CPU-driven in original, we add it for musicality)
// ============================================================================
enum EnvStage {
    ENV_IDLE = 0,
    ENV_ATTACK,
    ENV_DECAY,
    ENV_SUSTAIN,
    ENV_RELEASE,
};

struct Envelope {
    int stage;
    float level;
    float attackRate;     // Level per output sample
    float decayRate;
    float sustainLevel;
    float releaseRate;

    Envelope() {
        stage = ENV_IDLE;
        level = 0;
        attackRate = 0.005f;
        decayRate = 0.001f;
        sustainLevel = 0.7f;
        releaseRate = 0.002f;
    }

    void trigger() {
        stage = ENV_ATTACK;
        level = 0;
    }

    void release() {
        if (stage != ENV_IDLE)
            stage = ENV_RELEASE;
    }

    float process() {
        switch (stage) {
            case ENV_ATTACK:
                level += attackRate;
                if (level >= 1.0f) {
                    level = 1.0f;
                    stage = ENV_DECAY;
                }
                break;
            case ENV_DECAY:
                level -= decayRate;
                if (level <= sustainLevel) {
                    level = sustainLevel;
                    stage = ENV_SUSTAIN;
                }
                break;
            case ENV_SUSTAIN:
                break;
            case ENV_RELEASE:
                level -= releaseRate;
                if (level <= 0) {
                    level = 0;
                    stage = ENV_IDLE;
                }
                break;
        }
        return level;
    }

    bool isDone() const { return stage == ENV_IDLE && level <= 0; }
};

// ============================================================================
// Voice structure
// ============================================================================
struct Voice {
    int midiNote;
    float velocity;
    bool active;

    uint32_t phase[MAX_LAYERS];       // 9.15 fixed-point phase accumulator, one per chip voice of the key
    uint32_t increment[MAX_LAYERS];   // phase increment per sample
    int layers;           // chip voices this key plays, 1-4
    int wavetableIdx;     // which wavetable to use
    int waveEnd;          // wave the table changes into
    float morph;          // 0 = the wave, 1 = the second wave
    float morphDir;       // +1 towards the second wave, -1 back

    Envelope env;

    Voice() { reset(); }

    void reset() {
        midiNote = -1;
        velocity = 0;
        active = false;
        std::memset(phase, 0, sizeof(phase));
        std::memset(increment, 0, sizeof(increment));
        layers = 1;
        wavetableIdx = 0;
        waveEnd = 0;
        morph = 0;
        morphDir = 1;
        env = Envelope();
    }
};

// ============================================================================
// Preset definition
// ============================================================================
struct Preset {
    float attack;         // Seconds from silence to full level
    float decay;          // Seconds from full level to silence; it stops at the sustain level
    float sustainLevel;
    float release;        // Seconds from full level to silence
    int wavetableIdx;     // which waveform to use
};

// ============================================================================
// Parameter IDs
// ============================================================================
enum ParamId {
    PARAM_VOLUME = 0,
    PARAM_WAVEFORM = 1,
    PARAM_ATTACK = 2,
    PARAM_DECAY = 3,
    PARAM_SUSTAIN = 4,
    PARAM_RELEASE = 5,
    PARAM_STEREO_WIDTH = 6,
    PARAM_DETUNE = 7,
    PARAM_OCTAVE = 8,
    PARAM_VOICES = 9,       // chip voices per key, 1-4
    PARAM_STACK = 10,       // interval set of those voices
    PARAM_WAVE_END = 11,    // second wave
    PARAM_WAVE_TIME = 12,   // seconds from the wave to the second wave, 0 = no change
    PARAM_WAVE_LOOP = 13,   // 1 = back and forth while the key sounds
};

// ============================================================================
// Main synth class
// ============================================================================
class ASCSynth {
public:
    ASCSynth() {
        sampleRate_ = 44100.0f;
        volume_ = 0.8f;
        currentWaveform_ = 0;
        stereoWidth_ = 0.3f;
        detune_ = 0.0f;
        octave_ = 0;
        layers_ = 1;
        stack_ = 0;
        waveEnd_ = 0;
        morphStep_ = 0.0f;
        waveLoop_ = false;
        pitchBendFactor_ = 1.0f;
        std::memset(wavetables_, 0, sizeof(wavetables_));
        initPresets();
    }

    void initialize(float sampleRate) {
        sampleRate_ = sampleRate;
        generateWavetables();
        loadPreset(0);

        for (int i = 0; i < NUM_VOICES; i++) {
            voices_[i].reset();
        }
    }

    // ========================================================================
    // MIDI note interface
    // ========================================================================

    void noteOn(int note, int velocity) {
        if (velocity == 0) { noteOff(note); return; }

        Voice* v = findFreeVoice(note);
        if (!v) return;

        v->midiNote = note;
        v->velocity = velocity / 127.0f;
        v->active = true;
        v->wavetableIdx = currentWaveform_;

        v->layers = layers_;
        v->waveEnd = waveEnd_;
        v->morph = 0;
        v->morphDir = 1;
        for (int k = 0; k < MAX_LAYERS; k++) {
            v->increment[k] = incrementOf(note, k);
            v->phase[k] = startPhase(k);
        }
        v->env = currentEnv_;
        v->env.trigger();
    }

    /** The level of the newest voice on this key, as if struck at this velocity, without a new attack. */
    void setNoteVolume(int note, int velocity) {
        for (int i = 0; i < NUM_VOICES; i++) {
            if (voices_[i].active && voices_[i].midiNote == note) voices_[i].velocity = std::clamp(velocity, 0, 127) / 127.0f;
        }
    }

    void noteOff(int note) {
        for (int i = 0; i < NUM_VOICES; i++) {
            if (voices_[i].active && voices_[i].midiNote == note) {
                voices_[i].env.release();
            }
        }
    }

    // Wave of the held notes only; the next note plays the instrument's wave
    void setWaveform(int index) {
        const int wave = std::max(0, std::min(NUM_WAVES - 1, index));
        for (Voice& v : voices_) {
            if (v.active && v.env.stage != ENV_RELEASE) v.wavetableIdx = wave;
        }
    }

    // Held notes start their wave again
    void phaseReset() {
        for (Voice& v : voices_) {
            if (v.active && v.env.stage != ENV_RELEASE) {
                for (int k = 0; k < MAX_LAYERS; k++) v.phase[k] = startPhase(k);
            }
        }
    }

    void allNotesOff() {
        for (int i = 0; i < NUM_VOICES; i++) {
            if (voices_[i].active) {
                voices_[i].env.release();
            }
        }
    }

    // ========================================================================
    // Audio processing
    // ========================================================================

    void process(uintptr_t outputPtrL, uintptr_t outputPtrR, int numSamples) {
        float* outL = reinterpret_cast<float*>(outputPtrL);
        float* outR = reinterpret_cast<float*>(outputPtrR);

        for (int i = 0; i < numSamples; i++) {
            float mixL = 0, mixR = 0;

            for (int v = 0; v < NUM_VOICES; v++) {
                Voice& voice = voices_[v];
                if (!voice.active) continue;

                float envLevel = voice.env.process();

                if (voice.env.isDone()) {
                    voice.active = false;
                    continue;
                }

                const int8_t* wt = wavetables_[voice.wavetableIdx];
                const int8_t* wtEnd = wavetables_[voice.waveEnd];
                // Simple stereo panning based on voice index; every other chip voice of a key sits on the other side
                const float keyPan = 0.5f + stereoWidth_ * (static_cast<float>(v) / (NUM_VOICES - 1) - 0.5f);

                for (int k = 0; k < voice.layers; k++) {
                    // Read wavetable with linear interpolation
                    uint32_t intPart = (voice.phase[k] >> PHASE_FRAC_BITS) & (WAVETABLE_SIZE - 1);
                    uint32_t nextPart = (intPart + 1) & (WAVETABLE_SIZE - 1);
                    float frac = static_cast<float>(voice.phase[k] & ((1 << PHASE_FRAC_BITS) - 1))
                               / static_cast<float>(1 << PHASE_FRAC_BITS);

                    float sample = wt[intPart] * (1.0f - frac) + wt[nextPart] * frac;
                    if (voice.morph > 0.0f) {
                        // The table on its way to the second wave, as a program rewriting the wave memory leaves it
                        const float end = wtEnd[intPart] * (1.0f - frac) + wtEnd[nextPart] * frac;
                        sample += (end - sample) * voice.morph;
                    }
                    sample /= 128.0f;  // normalize to -1..+1

                    sample *= envLevel * voice.velocity;

                    const float pan = (k & 1) ? 1.0f - keyPan : keyPan;
                    mixL += sample * (1.0f - pan);
                    mixR += sample * pan;

                    // Advance phase with optional detune: every other key, and the further chip voices of a key
                    int32_t detuneOffset = 0;
                    if (detune_ > 0) {
                        const float share = ((v & 1) ? 1.0f : 0.0f) + LAYER_DETUNE[k];
                        if (share != 0.0f) detuneOffset = static_cast<int32_t>(voice.increment[k] * detune_ * 0.02f * share);
                    }
                    voice.phase[k] += voice.increment[k] + static_cast<uint32_t>(detuneOffset);
                }

                if (morphStep_ > 0.0f) {
                    voice.morph += voice.morphDir * morphStep_;
                    if (voice.morph >= 1.0f) {
                        voice.morph = 1.0f;
                        if (waveLoop_) voice.morphDir = -1.0f;
                    } else if (voice.morph <= 0.0f) {
                        voice.morph = 0.0f;
                        voice.morphDir = 1.0f;
                    }
                }
            }

            outL[i] = std::max(-1.0f, std::min(1.0f, mixL * volume_));
            outR[i] = std::max(-1.0f, std::min(1.0f, mixR * volume_));
        }
    }

    // ========================================================================
    // Parameter control
    // ========================================================================

    void setParameter(int paramId, float value) {
        switch (paramId) {
            case PARAM_VOLUME:
                volume_ = std::max(0.0f, std::min(1.0f, value));
                break;
            case PARAM_WAVEFORM:
                currentWaveform_ = std::max(0, std::min(NUM_WAVES - 1, static_cast<int>(value)));
                break;
            case PARAM_ATTACK:
                currentEnv_.attackRate = levelPerSample(value);
                break;
            case PARAM_DECAY:
                currentEnv_.decayRate = levelPerSample(value);
                break;
            case PARAM_SUSTAIN:
                currentEnv_.sustainLevel = std::max(0.0f, std::min(1.0f, value));
                break;
            case PARAM_RELEASE:
                currentEnv_.releaseRate = levelPerSample(value);
                break;
            case PARAM_STEREO_WIDTH:
                stereoWidth_ = std::max(0.0f, std::min(1.0f, value));
                break;
            case PARAM_DETUNE:
                detune_ = std::max(0.0f, std::min(1.0f, value));
                break;
            case PARAM_OCTAVE:
                octave_ = std::max(-3, std::min(3, static_cast<int>(std::lround(value))));
                retune();
                break;
            case PARAM_VOICES:
                layers_ = std::max(1, std::min(MAX_LAYERS, static_cast<int>(std::lround(value))));
                break;
            case PARAM_STACK:
                stack_ = std::max(0, std::min(NUM_STACKS - 1, static_cast<int>(std::lround(value))));
                retune();
                break;
            case PARAM_WAVE_END:
                waveEnd_ = std::max(0, std::min(NUM_WAVES - 1, static_cast<int>(std::lround(value))));
                break;
            case PARAM_WAVE_TIME:
                morphStep_ = value > 0.0f ? levelPerSample(value) : 0.0f;
                break;
            case PARAM_WAVE_LOOP:
                waveLoop_ = value >= 0.5f;
                break;
        }
    }

    void setVolume(float v) { volume_ = std::max(0.0f, std::min(1.0f, v)); }

    void controlChange(int cc, int value) {
        float normalized = value / 127.0f;
        switch (cc) {
            case 1:  // Mod wheel → detune
                detune_ = normalized;
                break;
            case 70: // Waveform select
                currentWaveform_ = static_cast<int>(normalized * (NUM_PRESETS - 1));
                break;
            case 73: // Attack
                currentEnv_.attackRate = levelPerSample(controllerSeconds(normalized));
                break;
            case 75: // Decay
                currentEnv_.decayRate = levelPerSample(controllerSeconds(normalized));
                break;
            case 79: // Sustain
                currentEnv_.sustainLevel = normalized;
                break;
            case 72: // Release
                currentEnv_.releaseRate = levelPerSample(controllerSeconds(normalized));
                break;
            case 74: // Stereo width
                stereoWidth_ = normalized;
                break;
            case 64: // Sustain pedal
                if (value < 64) {
                    for (int i = 0; i < NUM_VOICES; i++) {
                        if (voices_[i].active && voices_[i].env.stage == ENV_SUSTAIN)
                            voices_[i].env.release();
                    }
                }
                break;
        }
    }

    void pitchBend(float value) {
        pitchBendFactor_ = std::pow(2.0f, value * 2.0f / 12.0f);
        retune();
    }

    void programChange(int program) {
        loadPreset(program % NUM_PRESETS);
    }

    void setMode(int mode) {
        loadPreset(mode % NUM_PRESETS);
    }

private:
    float sampleRate_;
    float volume_;
    int currentWaveform_;
    float stereoWidth_;
    float detune_;
    int layers_;          // Chip voices the next key plays
    int stack_;           // Row of STACKS
    int waveEnd_;         // Second wave of the next key
    float morphStep_;     // Way to the second wave per output sample, 0 = the wave stays
    bool waveLoop_;       // Back and forth instead of once
    int octave_;          // Shifts the sound only: a voice keeps the key it was played with, for the key-off
    float pitchBendFactor_;

    Voice voices_[NUM_VOICES];
    int8_t wavetables_[NUM_WAVES][WAVETABLE_SIZE];
    Envelope currentEnv_;
    Preset presets_[NUM_PRESETS];

    // increment = freq * WAVETABLE_SIZE * (1 << PHASE_FRAC_BITS) / sampleRate
    uint32_t incrementOf(int note, int layer) const {
        const float freq = 440.0f * std::pow(2.0f, (note - 69 + STACKS[stack_][layer]) / 12.0f + octave_) * pitchBendFactor_;
        return static_cast<uint32_t>(std::max(0.0f, freq * static_cast<float>(WAVETABLE_SIZE << PHASE_FRAC_BITS) / sampleRate_));
    }

    void retune() {
        for (Voice& v : voices_) {
            if (!v.active || v.midiNote < 0) continue;
            for (int k = 0; k < MAX_LAYERS; k++) v.increment[k] = incrementOf(v.midiNote, k);
        }
    }

    // The further chip voices of a key start a quarter turn apart, so a stack does not begin with all peaks at once
    static uint32_t startPhase(int layer) { return static_cast<uint32_t>(layer * (WAVETABLE_SIZE / 4)) << PHASE_FRAC_BITS; }

    // Wave from the levels of its harmonics (amps[0] = the fundamental), peak at 120
    void additive(int idx, const float* amps, int count) {
        float buf[WAVETABLE_SIZE];
        float peak = 1e-9f;
        for (int i = 0; i < WAVETABLE_SIZE; i++) {
            float v = 0;
            for (int h = 0; h < count; h++) {
                if (amps[h] != 0.0f) v += amps[h] * sinf(2.0f * PI * (h + 1) * i / WAVETABLE_SIZE);
            }
            buf[i] = v;
            peak = std::max(peak, std::fabs(v));
        }
        for (int i = 0; i < WAVETABLE_SIZE; i++) {
            wavetables_[idx][i] = static_cast<int8_t>(120.0f * buf[i] / peak);
        }
    }

    // Sung vowel at middle C: a falling harmonic series through three resonances (Hz, level)
    void vowel(int idx, const float formants[3][2]) {
        float amps[32];
        for (int h = 0; h < 32; h++) {
            const float hz = 261.63f * (h + 1);
            float level = 0;
            for (int f = 0; f < 3; f++) {
                const float d = (hz - formants[f][0]) / 220.0f;
                level += formants[f][1] * std::exp(-d * d);
            }
            amps[h] = level / (h + 1);
        }
        amps[0] += 0.5f;
        additive(idx, amps, 32);
    }

    // Envelope time in seconds over the full level range
    float levelPerSample(float seconds) const {
        return seconds > 0.0f ? static_cast<float>(1.0 / (static_cast<double>(seconds) * sampleRate_)) : 1.0f;
    }

    // Controller 0-1 over the range of the panel knobs, 0.0002 to 2 seconds in equal ratios
    static float controllerSeconds(float normalized) { return 0.0002f * std::pow(10000.0f, normalized); }

    // ========================================================================
    // Wavetable generation
    // ========================================================================

    void generateWavetables() {
        // 0: Sine
        for (int i = 0; i < WAVETABLE_SIZE; i++) {
            wavetables_[0][i] = static_cast<int8_t>(127.0f * sinf(2.0f * PI * i / WAVETABLE_SIZE));
        }

        // 1: Triangle
        for (int i = 0; i < WAVETABLE_SIZE; i++) {
            float t = static_cast<float>(i) / WAVETABLE_SIZE;
            float v = (t < 0.25f) ? 4.0f * t :
                      (t < 0.75f) ? 2.0f - 4.0f * t :
                                    4.0f * t - 4.0f;
            wavetables_[1][i] = static_cast<int8_t>(127.0f * v);
        }

        // 2: Sawtooth
        for (int i = 0; i < WAVETABLE_SIZE; i++) {
            float t = static_cast<float>(i) / WAVETABLE_SIZE;
            wavetables_[2][i] = static_cast<int8_t>(127.0f * (1.0f - 2.0f * t));
        }

        // 3: Square (50% duty)
        for (int i = 0; i < WAVETABLE_SIZE; i++) {
            wavetables_[3][i] = (i < WAVETABLE_SIZE / 2) ? 100 : -100;
        }

        // 4: Pulse (25% duty)
        for (int i = 0; i < WAVETABLE_SIZE; i++) {
            wavetables_[4][i] = (i < WAVETABLE_SIZE / 4) ? 120 : -40;
        }

        // 5: Organ (harmonics 1 + 1/2 * h2 + 1/3 * h3 + 1/4 * h4)
        for (int i = 0; i < WAVETABLE_SIZE; i++) {
            float v = sinf(2.0f * PI * i / WAVETABLE_SIZE);
            v += 0.5f * sinf(4.0f * PI * i / WAVETABLE_SIZE);
            v += 0.33f * sinf(6.0f * PI * i / WAVETABLE_SIZE);
            v += 0.25f * sinf(8.0f * PI * i / WAVETABLE_SIZE);
            wavetables_[5][i] = static_cast<int8_t>(60.0f * v);
        }

        // 6: Piano-like (odd harmonics with decay)
        for (int i = 0; i < WAVETABLE_SIZE; i++) {
            float v = sinf(2.0f * PI * i / WAVETABLE_SIZE);
            v += 0.6f * sinf(6.0f * PI * i / WAVETABLE_SIZE);   // 3rd
            v += 0.3f * sinf(10.0f * PI * i / WAVETABLE_SIZE);  // 5th
            v += 0.15f * sinf(14.0f * PI * i / WAVETABLE_SIZE); // 7th
            v += 0.1f * sinf(18.0f * PI * i / WAVETABLE_SIZE);  // 9th
            wavetables_[6][i] = static_cast<int8_t>(55.0f * v);
        }

        // 7: Strings (detuned partials for chorus effect)
        for (int i = 0; i < WAVETABLE_SIZE; i++) {
            float v = sinf(2.0f * PI * i / WAVETABLE_SIZE);
            v += 0.7f * sinf(2.0f * PI * 1.003f * i / WAVETABLE_SIZE);
            v += 0.5f * sinf(4.0f * PI * i / WAVETABLE_SIZE);
            v += 0.35f * sinf(4.0f * PI * 0.998f * i / WAVETABLE_SIZE);
            wavetables_[7][i] = static_cast<int8_t>(45.0f * v);
        }
        // The waves below belong to no program. Each is computed, none is a recording.
        float a[32];
        auto clear = [&a]() { for (float& x : a) x = 0.0f; };

        // 8: Electric piano (round tone with a tine high above)
        clear(); a[0] = 1.0f; a[1] = 0.28f; a[2] = 0.08f; a[6] = 0.14f; a[13] = 0.06f;
        additive(8, a, 32);

        // 9: Bell (partials spread far apart)
        clear(); a[0] = 0.6f; a[3] = 1.0f; a[6] = 0.5f; a[10] = 0.35f; a[15] = 0.2f; a[22] = 0.1f;
        additive(9, a, 32);

        // 10, 11: Choir vowels
        static const float AH[3][2] = { { 800.0f, 1.0f }, { 1150.0f, 0.6f }, { 2900.0f, 0.5f } };
        static const float OO[3][2] = { { 350.0f, 1.0f }, { 640.0f, 0.4f }, { 2700.0f, 0.1f } };
        vowel(10, AH);
        vowel(11, OO);

        // 12: Brass (full series, the upper harmonics falling away)
        for (int h = 0; h < 32; h++) a[h] = (h < 6 ? 1.0f : std::exp(-(h - 5) / 3.0f)) / (h + 1);
        additive(12, a, 20);

        // 13: Plucked string (plucked at a fifth of its length)
        for (int h = 0; h < 32; h++) a[h] = sinf(PI * (h + 1) / 5.0f) / ((h + 1) * std::sqrt(static_cast<float>(h + 1)));
        additive(13, a, 32);

        // 14: Round bass
        clear(); a[0] = 1.0f; a[1] = 0.5f; a[2] = 0.3f; a[3] = 0.1f; a[4] = 0.05f;
        additive(14, a, 8);

        // 15: Clarinet (odd harmonics)
        clear(); for (int h = 0; h < 11; h += 2) a[h] = 1.0f / (h + 1);
        a[2] *= 1.5f;
        additive(15, a, 12);

        // 16: Clavinet (narrow pulse)
        for (int h = 0; h < 32; h++) a[h] = sinf(PI * (h + 1) * 0.12f) / (h + 1);
        additive(16, a, 30);

        // 17: Vibraphone
        clear(); a[0] = 1.0f; a[3] = 0.35f; a[9] = 0.1f;
        additive(17, a, 12);

        // 18: Full organ (stops at 16, 8, 5 1/3, 4, 2 2/3 and 2 foot)
        clear(); a[0] = 1.0f; a[1] = 0.9f; a[2] = 0.6f; a[3] = 0.7f; a[5] = 0.4f; a[7] = 0.5f;
        additive(18, a, 8);

        // 19: Soft saw (for string sections)
        for (int h = 0; h < 32; h++) a[h] = std::exp(-h / 6.0f) / (h + 1);
        additive(19, a, 16);

        // 20: Glass
        clear(); a[0] = 0.5f; a[4] = 0.7f; a[7] = 0.5f; a[11] = 0.3f;
        additive(20, a, 12);

        // 21: Harpsichord (bright, the harmonics falling slowly)
        for (int h = 0; h < 32; h++) a[h] = ((h & 1) ? 0.6f : 1.0f) / std::sqrt(static_cast<float>(h + 1));
        additive(21, a, 28);

        // 22: Oboe (weak fundamental, strong middle)
        clear(); a[0] = 0.4f; a[1] = 0.7f; a[2] = 1.0f; a[3] = 0.9f; a[4] = 0.8f; a[5] = 0.35f; a[6] = 0.2f; a[7] = 0.1f;
        additive(22, a, 8);

        // 23: Noise (512 fixed random bytes; it buzzes at the pitch of the key)
        uint32_t seed = 0x12345678u;
        for (int i = 0; i < WAVETABLE_SIZE; i++) {
            seed = seed * 1664525u + 1013904223u;
            wavetables_[23][i] = static_cast<int8_t>(static_cast<int>(seed >> 24) - 128);
        }
    }

    // ========================================================================
    // Presets
    // ========================================================================

    void initPresets() {
        // 0: Sine Pad - smooth, sustained
        presets_[0] = { 0.01042f, 0.04167f, 0.8f, 0.02083f, 0 };
        // 1: Triangle Lead - snappy
        presets_[1] = { 0.002083f, 0.01042f, 0.6f, 0.006944f, 1 };
        // 2: Saw Bass - punchy
        presets_[2] = { 0.001042f, 0.006944f, 0.5f, 0.004167f, 2 };
        // 3: Square Retro - 8-bit
        presets_[3] = { 0.0004167f, 0.02083f, 0.7f, 0.01042f, 3 };
        // 4: Pulse Nasal - thin
        presets_[4] = { 0.0006944f, 0.01042f, 0.6f, 0.005208f, 4 };
        // 5: Organ - sustained
        presets_[5] = { 0.002604f, 0.06944f, 0.9f, 0.02083f, 5 };
        // 6: Piano - percussive
        presets_[6] = { 0.0004167f, 0.005208f, 0.3f, 0.01042f, 6 };
        // 7: Strings - slow attack
        presets_[7] = { 0.02083f, 0.04167f, 0.85f, 0.02083f, 7 };
    }

    void loadPreset(int idx) {
        if (idx < 0 || idx >= NUM_PRESETS) return;
        const Preset& p = presets_[idx];
        currentWaveform_ = p.wavetableIdx;
        currentEnv_.attackRate = levelPerSample(p.attack);
        currentEnv_.decayRate = levelPerSample(p.decay);
        currentEnv_.sustainLevel = p.sustainLevel;
        currentEnv_.releaseRate = levelPerSample(p.release);
    }

    // ========================================================================
    // Voice allocation
    // ========================================================================

    Voice* findFreeVoice(int note) {
        for (int i = 0; i < NUM_VOICES; i++) {
            if (voices_[i].active && voices_[i].midiNote == note) return &voices_[i];
        }
        for (int i = 0; i < NUM_VOICES; i++) {
            if (!voices_[i].active) return &voices_[i];
        }
        for (int i = 0; i < NUM_VOICES; i++) {
            if (voices_[i].env.stage == ENV_RELEASE) return &voices_[i];
        }
        int minIdx = 0;
        float minLevel = 2.0f;
        for (int i = 0; i < NUM_VOICES; i++) {
            if (voices_[i].env.level < minLevel) {
                minLevel = voices_[i].env.level;
                minIdx = i;
            }
        }
        return &voices_[minIdx];
    }
};

// ============================================================================
// Emscripten bindings
// ============================================================================

EMSCRIPTEN_BINDINGS(ASCModule) {
    emscripten::class_<ASCSynth>("ASCSynth")
        .constructor<>()
        .function("initialize", &ASCSynth::initialize)
        .function("noteOn", &ASCSynth::noteOn)
        .function("noteOff", &ASCSynth::noteOff)
        .function("setNoteVolume", &ASCSynth::setNoteVolume)
        .function("allNotesOff", &ASCSynth::allNotesOff)
        .function("setWaveform", &ASCSynth::setWaveform)
        .function("phaseReset", &ASCSynth::phaseReset)
        .function("process", &ASCSynth::process)
        .function("setParameter", &ASCSynth::setParameter)
        .function("setVolume", &ASCSynth::setVolume)
        .function("controlChange", &ASCSynth::controlChange)
        .function("pitchBend", &ASCSynth::pitchBend)
        .function("programChange", &ASCSynth::programChange)
        .function("setMode", &ASCSynth::setMode);
}

} // namespace devilbox
