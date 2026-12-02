/**
 * TapeEcho2Effect.cpp - WASM shell around the vendored Tape Echo 2 DSP.
 *
 * DSP: ported/ (verbatim copy of src/ported/ from
 * https://github.com/athousanddetails/schwung-tape-echo2, itself the Dusk Audio
 * Tape Echo 2 core). Copyright (C) 2026 Dusk Audio and athousanddetails.
 * GPL-3.0, see LICENSE in this directory. This shell only maps DEViLBOX
 * parameter ids onto the TapeEchoDSP setters, as the upstream Move shell
 * (src/dsp/tape_echo_plugin.cpp te2_push) does.
 */

#include "WASMEffectBase.h"
#include "core/TapeEchoDSP.hpp"

#include <algorithm>
#include <cstring>

namespace devilbox {

enum TapeEcho2Param {
    PARAM_MODE = 0,        // 1..12 (RE-201 head layout)
    PARAM_REPEAT_RATE,     // 0 = slow motor, 1 = fast
    PARAM_INTENSITY,       // feedback; above ~0.75 self-oscillates
    PARAM_ECHO_LEVEL,
    PARAM_REVERB_LEVEL,
    PARAM_DRY_LEVEL,
    PARAM_BASS,            // -1..1
    PARAM_TREBLE,          // -1..1
    PARAM_INPUT_GAIN,      // preamp drive
    PARAM_WOW_FLUTTER,
    PARAM_TAPE_AGE,        // 0 New, 1 Used, 2 Old
    PARAM_OUTPUT_VOLUME,
    PARAM_ECHO_PAN,
    PARAM_REVERB_PAN,
    PARAM_INPUT_SEND,      // 0/1
    PARAM_MIX,             // dry / combined-wet crossfade
    PARAM_PING_PONG,       // 0/1
    PARAM_STEREO_WIDTH,
    // Write-only convenience: leading-head delay in ms for the current mode.
    // Converted with the upstream motor law (repeatRateForDelayMs), so the
    // dub bus can ask for a time without a TypeScript copy of the curve.
    PARAM_DELAY_MS,
    PARAM_COUNT
};

static const char* PARAM_NAMES[PARAM_COUNT] = {
    "Mode", "Repeat Rate", "Intensity", "Echo Level", "Reverb Level", "Dry Level",
    "Bass", "Treble", "Input Gain", "Wow Flutter", "Tape Age", "Output Volume",
    "Echo Pan", "Reverb Pan", "Input Send", "Mix", "Ping Pong", "Stereo Width",
    "Delay Ms"
};

static const float PARAM_MINS[PARAM_COUNT] = {
    1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, -1.0f, -1.0f, 0.0f, 0.0f, 0.0f, 0.0f,
    0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f
};

static const float PARAM_MAXS[PARAM_COUNT] = {
    12.0f, 1.0f, 1.0f, 1.0f, 1.0f, 1.0f, 1.0f, 1.0f, 1.0f, 1.0f, 2.0f, 1.0f,
    1.0f, 1.0f, 1.0f, 1.0f, 1.0f, 1.0f, 2000.0f
};

// Defaults = upstream Move shell defaults (src/dsp/te2_params.h).
static const float PARAM_DEFAULTS[PARAM_COUNT] = {
    3.0f, 0.414888f, 0.44f, 1.0f, 0.35f, 1.0f, 0.0f, 0.0f, 0.5f, 0.0f, 1.0f, 0.5f,
    0.5f, 0.5f, 1.0f, 0.5f, 0.0f, 0.0f, 400.0f
};

class TapeEcho2Effect : public WASMEffectBase {
public:
    TapeEcho2Effect() {
        for (int i = 0; i < PARAM_COUNT; ++i)
            params_[i] = PARAM_DEFAULTS[i];
    }

    ~TapeEcho2Effect() override = default;

    void initialize(int sampleRate) override {
        WASMEffectBase::initialize(sampleRate);
        dsp_.prepare((double)sampleRate, DEFAULT_BLOCK_SIZE * 4);
        dsp_.reset();
        applyAllParams();
    }

    void process(float* inputL, float* inputR,
                 float* outputL, float* outputR, int numSamples) override
    {
        numSamples = std::min(numSamples, DEFAULT_BLOCK_SIZE * 4);

        if (!isInitialized_) {
            if (inputL != outputL) std::memcpy(outputL, inputL, numSamples * sizeof(float));
            if (inputR != outputR) std::memcpy(outputR, inputR, numSamples * sizeof(float));
            return;
        }

        const float* ins[2] = { inputL, inputR };
        float* outs[2] = { outputL, outputR };
        dsp_.processBlock(ins, outs, 2, numSamples);
    }

    void setParameter(int paramId, float value) override {
        if (paramId < 0 || paramId >= PARAM_COUNT) return;
        params_[paramId] = std::clamp(value, PARAM_MINS[paramId], PARAM_MAXS[paramId]);
        if (paramId == PARAM_DELAY_MS) {
            params_[PARAM_REPEAT_RATE] = rateForDelayMs(params_[PARAM_DELAY_MS]);
            applyParam(PARAM_REPEAT_RATE);
            return;
        }
        applyParam(paramId);
    }

    float getParameter(int paramId) const override {
        if (paramId < 0 || paramId >= PARAM_COUNT) return 0.0f;
        return params_[paramId];
    }

    int getParameterCount() const override { return PARAM_COUNT; }
    const char* getParameterName(int paramId) const override {
        return (paramId >= 0 && paramId < PARAM_COUNT) ? PARAM_NAMES[paramId] : "";
    }
    float getParameterMin(int paramId) const override {
        return (paramId >= 0 && paramId < PARAM_COUNT) ? PARAM_MINS[paramId] : 0.0f;
    }
    float getParameterMax(int paramId) const override {
        return (paramId >= 0 && paramId < PARAM_COUNT) ? PARAM_MAXS[paramId] : 1.0f;
    }
    float getParameterDefault(int paramId) const override {
        return (paramId >= 0 && paramId < PARAM_COUNT) ? PARAM_DEFAULTS[paramId] : 0.0f;
    }

private:
    duskaudio::TapeEchoDSP dsp_;
    float params_[PARAM_COUNT];

    float rateForDelayMs(float ms) const {
        const int mode = (int)(params_[PARAM_MODE] + 0.5f);
        const float ratio = duskaudio::TapeEchoDSP::leadingHeadRatioForMode(mode);
        const float offset = duskaudio::TapeEchoDSP::leadingHeadOffsetMsForMode(mode);
        return duskaudio::TapeEchoDSP::repeatRateForDelayMs((ms - offset) / ratio);
    }

    void applyParam(int id) {
        const float v = params_[id];
        switch (id) {
            case PARAM_MODE:          dsp_.setMode((int)(v + 0.5f)); break;
            case PARAM_REPEAT_RATE:   dsp_.setRepeatRate(v); break;
            case PARAM_INTENSITY:     dsp_.setIntensity(v); break;
            case PARAM_ECHO_LEVEL:    dsp_.setEchoLevel(v); break;
            case PARAM_REVERB_LEVEL:  dsp_.setReverbLevel(v); break;
            case PARAM_DRY_LEVEL:     dsp_.setDryLevel(v); break;
            case PARAM_BASS:          dsp_.setBass(v); break;
            case PARAM_TREBLE:        dsp_.setTreble(v); break;
            case PARAM_INPUT_GAIN:    dsp_.setInputGain(v); break;
            case PARAM_WOW_FLUTTER:   dsp_.setWowFlutter(v); break;
            case PARAM_TAPE_AGE:      dsp_.setTapeAge((float)(int)(v + 0.5f) * 0.5f); break;
            case PARAM_OUTPUT_VOLUME: dsp_.setOutputVolume(v); break;
            case PARAM_ECHO_PAN:      dsp_.setEchoPan(v); break;
            case PARAM_REVERB_PAN:    dsp_.setReverbPan(v); break;
            case PARAM_INPUT_SEND:    dsp_.setInputSend(v > 0.5f); break;
            case PARAM_MIX:           dsp_.setMix(v); break;
            case PARAM_PING_PONG:     dsp_.setPingPong(v > 0.5f); break;
            case PARAM_STEREO_WIDTH:  dsp_.setStereoWidth(v); break;
            default: break;
        }
    }

    void applyAllParams() {
        // PARAM_DELAY_MS is write-only; the stored repeat rate is the truth.
        for (int i = 0; i < PARAM_DELAY_MS; ++i) applyParam(i);
    }
};

#ifdef __EMSCRIPTEN__
EXPORT_WASM_EFFECT(TapeEcho2Effect)
#endif

} // namespace devilbox
