/**
 * NoiseGateWASM.cpp — Noise Gate effect for DEViLBOX
 * 
 * Inspired by abGate (LV2 noise gate plugin from Zynthian).
 * Simple envelope-following gate with threshold, attack, hold, release,
 * and optional sidechain high-pass filter.
 *
 * Build: emcmake cmake .. && emmake make
 * Output: public/noise-gate/NoiseGate.{js,wasm}
 */

#include <cmath>
#include <cstring>
#include <algorithm>
#include <emscripten/emscripten.h>

static constexpr int MAX_INSTANCES = 32;

// ─── High-pass filter for sidechain ─────────────────────────────────────────

class HighPassFilter {
public:
    void setFrequency(float freq, float sampleRate) {
        float rc = 1.0f / (2.0f * 3.14159265f * freq);
        float dt = 1.0f / sampleRate;
        alpha_ = rc / (rc + dt);
    }
    float process(float input) {
        float output = alpha_ * (prevOutput_ + input - prevInput_);
        prevInput_ = input;
        prevOutput_ = output;
        return output;
    }
    void reset() { prevInput_ = prevOutput_ = 0.0f; }
private:
    float alpha_ = 1.0f;
    float prevInput_ = 0.0f;
    float prevOutput_ = 0.0f;
};

// ─── Noise Gate Instance ────────────────────────────────────────────────────

struct NoiseGateInstance {
    bool active = false;
    float sampleRate = 48000.0f;

    // Parameters
    float thresholdDb = -40.0f;   // Gate threshold in dB
    float attackMs = 0.5f;        // Attack time ms
    float holdMs = 50.0f;         // Hold time ms
    float releaseMs = 100.0f;     // Release time ms
    float range = 0.0f;           // Range: 0 = full gate, 1 = no gating
    float hpfFreq = 0.0f;         // Sidechain HPF frequency (0 = off)

    // State
    float envRelease = 0.0f;   // peak detector decay per sample (fixed 20 ms)
    float gainAttack = 0.0f;   // gain smoothing per sample while opening (Attack time)
    float gainRelease = 0.0f;  // gain smoothing per sample while closing (Release time)
    HighPassFilter hpfL, hpfR;
    float envelope = 0.0f;
    float gateGain = 0.0f;
    int holdCounter = 0;
    bool gateOpen = false;

    void init(float sr) {
        sampleRate = sr;
        updateCoefficients();
        hpfL.reset();
        hpfR.reset();
        envelope = 0.0f;
        gateGain = 0.0f;
        holdCounter = 0;
        gateOpen = false;
    }

    void updateCoefficients() {
        auto coeff = [this](float ms) { return std::exp(-1.0f / (ms * 0.001f * sampleRate)); };
        gainAttack = coeff(attackMs);
        gainRelease = coeff(releaseMs);
        // Detector decay is fixed: long enough to bridge a 50 Hz cycle, short enough
        // that Hold and Release (not the detector) set how long the gate stays open
        envRelease = coeff(20.0f);
        if (hpfFreq > 20.0f) {
            hpfL.setFrequency(hpfFreq, sampleRate);
            hpfR.setFrequency(hpfFreq, sampleRate);
        }
    }

    void process(const float* inL, const float* inR,
                 float* outL, float* outR, int numSamples)
    {
        float threshLin = std::pow(10.0f, thresholdDb / 20.0f);
        int holdSamples = static_cast<int>(holdMs * 0.001f * sampleRate);
        float minGain = range; // 0 = full silence when closed, 1 = no gating

        for (int i = 0; i < numSamples; i++) {
            // Sidechain signal (optionally high-pass filtered)
            float scL = inL[i];
            float scR = inR[i];
            if (hpfFreq > 20.0f) {
                scL = hpfL.process(scL);
                scR = hpfR.process(scR);
            }

            // Peak detector: instant rise, fixed decay
            float peak = std::max(std::abs(scL), std::abs(scR));
            envelope = peak > envelope ? peak : envelope * envRelease;

            // Gate logic with hold
            if (envelope >= threshLin) {
                gateOpen = true;
                holdCounter = holdSamples;
            } else if (holdCounter > 0) {
                holdCounter--;
                // Gate stays open during hold
            } else {
                gateOpen = false;
            }

            // Gain opens over the Attack time and closes over the Release time
            float targetGain = gateOpen ? 1.0f : minGain;
            float c = gateOpen ? gainAttack : gainRelease;
            gateGain = targetGain + c * (gateGain - targetGain);

            outL[i] = inL[i] * gateGain;
            outR[i] = inR[i] * gateGain;
        }
    }
};

// ─── Instance Pool ──────────────────────────────────────────────────────────

static NoiseGateInstance instances[MAX_INSTANCES];

static int findFreeSlot() {
    for (int i = 0; i < MAX_INSTANCES; i++) {
        if (!instances[i].active) return i;
    }
    return -1;
}

// ─── Exported C API ─────────────────────────────────────────────────────────

extern "C" {

EMSCRIPTEN_KEEPALIVE
int noise_gate_create(int sampleRate) {
    int slot = findFreeSlot();
    if (slot < 0) return -1;
    instances[slot].active = true;
    instances[slot].init(static_cast<float>(sampleRate));
    return slot;
}

EMSCRIPTEN_KEEPALIVE
void noise_gate_destroy(int handle) {
    if (handle >= 0 && handle < MAX_INSTANCES) {
        instances[handle].active = false;
    }
}

EMSCRIPTEN_KEEPALIVE
void noise_gate_process(int handle, float* inL, float* inR,
                        float* outL, float* outR, int numSamples) {
    if (handle < 0 || handle >= MAX_INSTANCES || !instances[handle].active) {
        if (outL && inL) std::memcpy(outL, inL, numSamples * sizeof(float));
        if (outR && inR) std::memcpy(outR, inR, numSamples * sizeof(float));
        return;
    }
    instances[handle].process(inL, inR, outL, outR, numSamples);
}

EMSCRIPTEN_KEEPALIVE
void noise_gate_set_threshold(int handle, float db) {
    if (handle >= 0 && handle < MAX_INSTANCES && instances[handle].active) {
        instances[handle].thresholdDb = std::clamp(db, -80.0f, 0.0f);
    }
}

EMSCRIPTEN_KEEPALIVE
void noise_gate_set_attack(int handle, float ms) {
    if (handle >= 0 && handle < MAX_INSTANCES && instances[handle].active) {
        instances[handle].attackMs = std::clamp(ms, 0.01f, 100.0f);
        instances[handle].updateCoefficients();
    }
}

EMSCRIPTEN_KEEPALIVE
void noise_gate_set_hold(int handle, float ms) {
    if (handle >= 0 && handle < MAX_INSTANCES && instances[handle].active) {
        instances[handle].holdMs = std::clamp(ms, 0.0f, 2000.0f);
    }
}

EMSCRIPTEN_KEEPALIVE
void noise_gate_set_release(int handle, float ms) {
    if (handle >= 0 && handle < MAX_INSTANCES && instances[handle].active) {
        instances[handle].releaseMs = std::clamp(ms, 1.0f, 5000.0f);
        instances[handle].updateCoefficients();
    }
}

EMSCRIPTEN_KEEPALIVE
void noise_gate_set_range(int handle, float range) {
    if (handle >= 0 && handle < MAX_INSTANCES && instances[handle].active) {
        instances[handle].range = std::clamp(range, 0.0f, 1.0f);
    }
}

EMSCRIPTEN_KEEPALIVE
void noise_gate_set_hpf(int handle, float freq) {
    if (handle >= 0 && handle < MAX_INSTANCES && instances[handle].active) {
        instances[handle].hpfFreq = std::clamp(freq, 0.0f, 2000.0f);
        instances[handle].updateCoefficients();
    }
}

} // extern "C"
