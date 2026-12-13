/**
 * DattorroPlateEffect.cpp — WASM wrapper for el-visio/dattorro-verb
 *
 * Implements Jon Dattorro's 1997 plate reverb algorithm ("Effect Design,
 * Part 1"). Single-file C implementation by Pauli Pölkki (MIT license)
 * drops into our WASMEffectBase harness — C source is compiled as C,
 * the wrapper links against it as C++.
 *
 * Character: metallic, "infinite" at high decay — closer to the Lexicon
 * PCM-70 / Mad Professor dub sound than MVerb's softer plate model.
 * Ships alongside MVerb (softer tuning) and MadProfessorPlate (MVerb
 * with pre/post EQ) so all three can be A/B'd at mix.
 */

#include "WASMEffectBase.h"

extern "C" {
#include "verb.h"
}

#include <cstring>
#include <algorithm>
#include <cmath>

namespace devilbox {

enum DattorroParam {
    PARAM_PREDELAY        = 0,
    PARAM_PREFILTER       = 1,
    PARAM_INPUT_DIFFUSION = 2,   // drives both inputDiffusion1 + inputDiffusion2
    PARAM_DECAY_DIFFUSION = 3,
    PARAM_DECAY           = 4,
    PARAM_DAMPING         = 5,
    PARAM_COUNT           = 6
};

static const char* PARAM_NAMES[PARAM_COUNT] = {
    "Predelay", "PreFilter", "InputDiffusion", "DecayDiffusion", "Decay", "Damping"
};
static const float PARAM_MINS[PARAM_COUNT]     = { 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f };
static const float PARAM_MAXS[PARAM_COUNT]     = { 1.0f, 1.0f, 1.0f, 1.0f, 1.0f, 1.0f };
// Defaults tuned for a medium-long PCM-70-ish plate.
static const float PARAM_DEFAULTS[PARAM_COUNT] = { 0.15f, 0.70f, 0.75f, 0.50f, 0.85f, 0.35f };

class DattorroPlateEffect : public WASMEffectBase {
public:
    DattorroPlateEffect()
        : verb_(nullptr)
    {
        for (int i = 0; i < PARAM_COUNT; ++i)
            params_[i] = PARAM_DEFAULTS[i];
    }

    ~DattorroPlateEffect() override {
        if (verb_) {
            DattorroVerb_delete(verb_);
            verb_ = nullptr;
        }
    }

    void initialize(int sampleRate) override {
        WASMEffectBase::initialize(sampleRate);
        if (verb_) {
            DattorroVerb_delete(verb_);
            verb_ = nullptr;
        }
        verb_ = DattorroVerb_create();
        applyAllParams();
    }

    void process(float* inputL, float* inputR,
                float* outputL, float* outputR, int numSamples) override
    {
        numSamples = std::min(numSamples, DEFAULT_BLOCK_SIZE * 4);

        if (!isInitialized_ || !verb_) {
            if (inputL != outputL) std::memcpy(outputL, inputL, numSamples * sizeof(float));
            if (inputR != outputR) std::memcpy(outputR, inputR, numSamples * sizeof(float));
            return;
        }

        // Dattorro's algorithm takes a single mono input and produces
        // stereo output via internal tap structure. Mix L+R before
        // pushing in; the reverb tank produces the L/R decorrelation.
        for (int i = 0; i < numSamples; ++i) {
            double mono = 0.5 * (static_cast<double>(inputL[i]) + static_cast<double>(inputR[i]));
            DattorroVerb_process(verb_, mono);
            outputL[i] = static_cast<float>(DattorroVerb_getLeft(verb_) * outNorm_);
            outputR[i] = static_cast<float>(DattorroVerb_getRight(verb_) * outNorm_);
        }
    }

    void setParameter(int paramId, float value) override {
        if (paramId < 0 || paramId >= PARAM_COUNT) return;
        params_[paramId] = clamp(value, PARAM_MINS[paramId], PARAM_MAXS[paramId]);
        if (verb_) applyParam(paramId);
    }

    float getParameter(int paramId) const override {
        if (paramId >= 0 && paramId < PARAM_COUNT) return params_[paramId];
        return 0.0f;
    }

    int getParameterCount() const override { return PARAM_COUNT; }
    const char* getParameterName(int paramId) const override {
        if (paramId >= 0 && paramId < PARAM_COUNT) return PARAM_NAMES[paramId];
        return "";
    }
    float getParameterMin(int paramId) const override {
        if (paramId >= 0 && paramId < PARAM_COUNT) return PARAM_MINS[paramId];
        return 0.0f;
    }
    float getParameterMax(int paramId) const override {
        if (paramId >= 0 && paramId < PARAM_COUNT) return PARAM_MAXS[paramId];
        return 1.0f;
    }
    float getParameterDefault(int paramId) const override {
        if (paramId >= 0 && paramId < PARAM_COUNT) return PARAM_DEFAULTS[paramId];
        return 0.0f;
    }

private:
    struct sDattorroVerb* verb_;
    float params_[PARAM_COUNT];
    /**
     * Output normalisation: the plate passes its level through at any decay.
     *
     * The tank's output energy grows with its feedback g, and its damping
     * loses some of each pass, so the growth is 1/(1 - rho*g^2) rather than
     * 1/(1 - g^2), on top of a fixed tap gain. Measured 2026-12-13 (headless,
     * the real WASM, pink noise, 100 % wet, 8 s so the long tails settle,
     * default damping 0.35): +4.2 dB at decay 0.1 rising to +14 dB at 0.95;
     * 4.25 dB - 10*log10(1 - 0.992*g^2) fits 0.1-0.95 within 0.15 dB. The
     * first fit (0.897) used a test noise that repeated every 419 samples and
     * left the plate up to 2.8 dB hot. The unscaled level
     * made the dub bus's plate drown the mix ("the echo/reverb is still on
     * overdrive drowning everything"). The inverse is applied here, as the
     * Dragonfly reverbs are scaled at source (combSumNorm).
     */
    double outNorm_ = 1.0;
    static constexpr double PLATE_TAP_GAIN_DB = 4.25;
    static constexpr double TANK_LOSS_RHO = 0.992;
    void updateOutNorm() {
        const double g = std::min(1.0, std::max(0.0, static_cast<double>(params_[PARAM_DECAY])));
        outNorm_ = std::sqrt(1.0 - TANK_LOSS_RHO * g * g) * std::pow(10.0, -PLATE_TAP_GAIN_DB / 20.0);
    }

    void applyAllParams() {
        for (int i = 0; i < PARAM_COUNT; ++i) applyParam(i);
    }

    void applyParam(int paramId) {
        if (!verb_) return;
        const double v = static_cast<double>(params_[paramId]);
        switch (paramId) {
            case PARAM_PREDELAY:
                DattorroVerb_setPreDelay(verb_, v);
                break;
            case PARAM_PREFILTER:
                DattorroVerb_setPreFilter(verb_, v);
                break;
            case PARAM_INPUT_DIFFUSION:
                // Single user-facing knob drives both input diffusion stages.
                // Dattorro's paper uses 0.75 / 0.625 as defaults; we keep the
                // ratio so the UI has one "thickness" control.
                DattorroVerb_setInputDiffusion1(verb_, v);
                DattorroVerb_setInputDiffusion2(verb_, v * 0.833);
                break;
            case PARAM_DECAY_DIFFUSION:
                DattorroVerb_setDecayDiffusion(verb_, v);
                break;
            case PARAM_DECAY:
                DattorroVerb_setDecay(verb_, v);
                updateOutNorm();
                break;
            case PARAM_DAMPING:
                DattorroVerb_setDamping(verb_, v);
                break;
        }
    }
};

#ifdef __EMSCRIPTEN__
EXPORT_WASM_EFFECT(DattorroPlateEffect)
#endif

} // namespace devilbox
