/**
 * SurgeWASM.cpp - Surge XT Hybrid Synth → WASMSynthBase adapter
 *
 * Wraps Surge XT's standalone DSP engine (surge-common) for use in
 * DEViLBOX's VSTBridge framework.
 *
 * Surge XT is a hybrid synthesizer by the Surge Synth Team (GPL v3).
 * Originally created by Claes Johanson / Vember Audio (2004-2018).
 *
 * Architecture:
 *   SurgeSynth (WASMSynthBase)
 *     └── SurgeSynthesizer  (complete DSP engine, no JUCE dependency)
 *           ├── Scene[2] (dual scene architecture)
 *           │     ├── Oscillator × 3 (12 types)
 *           │     ├── FilterChain (quad SIMD processing)
 *           │     ├── Envelope × 2
 *           │     └── LFO × 12 (6 voice + 6 scene)
 *           └── FX[16] (32 effect types)
 *
 * Surge's DSP engine is fully standalone in src/common/ (no JUCE needed).
 * It uses SST libraries for filters, waveshapers, and effects.
 */

#include "../common/WASMSynthBase.h"
#include "../common/WASMExports.h"

#include "SurgeSynthesizer.h"
#include "SurgeStorage.h"
#include "SurgeBuiltinWavetables.h"
#include "airwindows/AirWindowsEffect.h"

#include "dsp/Oscillator.h"
#include "dsp/modulators/ADSRModulationSource.h"
#include "dsp/modulators/LFOModulationSource.h"
#include "sst/filters/HalfRateFilter.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <memory>
#include <vector>

namespace devilbox {

/**
 * Minimal PluginLayer for Surge — the engine requires this callback interface.
 * In a real plugin, this notifies the host of parameter changes.
 * In WASM, we just absorb the callbacks.
 */
class WASMPluginLayer : public SurgeSynthesizer::PluginLayer {
public:
    void surgeParameterUpdated(const SurgeSynthesizer::ID& id, float value) override {
        (void)id; (void)value;
    }
    void surgeMacroUpdated(long macroNum, float value) override {
        (void)macroNum; (void)value;
    }
};

class SurgeSynth : public WASMSynthBase {
public:
    SurgeSynth() : synth_(nullptr) {}

    ~SurgeSynth() override {
        delete synth_;
        synth_ = nullptr;
    }

    void initialize(int sampleRate) override {
        WASMSynthBase::initialize(sampleRate);

        // Create Surge synthesizer with our stub PluginLayer
        // Empty data path = skip file-based patch/wavetable loading
        synth_ = new SurgeSynthesizer(&pluginLayer_, "");
        synth_->setSamplerate(static_cast<float>(sampleRate));
        // SurgeStorage reads this from the JUCE binary data, which this build does not have
        synth_->storage.load_wt_wt_mem(reinterpret_cast<const char*>(kWindowsWt), sizeof(kWindowsWt), &synth_->storage.WindowWT);
        fillEmptyWavetables();
        synth_->time_data.ppqPos = 0;
        setTempo(120.0);

        // Surge processes in fixed BLOCK_SIZE chunks (typically 32)
        blockSize_ = BLOCK_SIZE;

        // Cache parameter metadata
        paramCount_ = 0;
        for (int i = 0; i < n_total_params; i++) {
            SurgeSynthesizer::ID surgeId;
            if (synth_->fromSynthSideId(i, surgeId)) paramCount_++;
        }
    }

    void noteOn(int midiNote, int velocity) override {
        if (!synth_) return;
        synth_->playNote(0, static_cast<char>(midiNote),
                         static_cast<char>(velocity), 0);
    }

    void noteOff(int midiNote) override {
        if (!synth_) return;
        synth_->releaseNote(0, static_cast<char>(midiNote), 0);
    }

    void allNotesOff() override {
        if (!synth_) return;
        synth_->allNotesOff();
    }

    void process(float* outputL, float* outputR, int numSamples) override {
        if (!synth_ || !isInitialized_) {
            std::memset(outputL, 0, numSamples * sizeof(float));
            std::memset(outputR, 0, numSamples * sizeof(float));
            return;
        }

        int samplesProcessed = 0;

        while (samplesProcessed < numSamples) {
            // Surge always processes exactly BLOCK_SIZE samples
            synth_->process();
            // The host moves the song position, as SurgeSynthProcessor::processBlock does; free-running LFOs start from it
            synth_->time_data.ppqPos += (double)BLOCK_SIZE * synth_->time_data.tempo / (60. * synth_->storage.samplerate);

            int chunk = numSamples - samplesProcessed;
            if (chunk > blockSize_) chunk = blockSize_;

            // Copy from Surge's internal output buffers
            std::memcpy(outputL + samplesProcessed, synth_->output[0],
                        chunk * sizeof(float));
            std::memcpy(outputR + samplesProcessed, synth_->output[1],
                        chunk * sizeof(float));

            samplesProcessed += chunk;
        }
    }

    void setParameter(int paramId, float value) override {
        if (float* step = stepAt(paramId)) {
            *step = std::clamp(value, 0.0f, 1.0f) * 2.0f - 1.0f;
            return;
        }
        if (!synth_ || paramId < 0 || paramId >= n_total_params) return;
        SurgeSynthesizer::ID surgeId;
        if (synth_->fromSynthSideId(paramId, surgeId)) {
            const Parameter& param = *synth_->storage.getPatch().param_ptr[paramId];
            const int before = param.val.i;
            synth_->setParameter01(surgeId, value);
            // Surge queues a new effect or oscillator type until the next audio block, which then puts in the defaults of
            // that type. A value set in between was lost.
            synth_->processAudioThreadOpsWhenAudioEngineUnavailable();
            // A new oscillator or effect type renames the parameters of its slot
            if (param.val.i != before && (param.ctrltype == ct_osctype || param.ctrltype == ct_fxtype || param.ctrltype == ct_airwindows_fx)) namesGeneration_++;
            // The same for the choice of an Airwindows effect, which AirWindowsEffect::process puts in
            if (param.ctrltype == ct_airwindows_fx && param.val.i != before && synth_->fx[param.ctrlgroup_entry]) {
                static_cast<AirWindowsEffect&>(*synth_->fx[param.ctrlgroup_entry]).setupSubFX(param.val.i, false);
            }
        }
    }

    float getParameter(int paramId) const override {
        if (const float* step = stepAt(paramId)) return (*step + 1.0f) * 0.5f;
        if (!synth_ || paramId < 0 || paramId >= n_total_params) return 0.0f;
        SurgeSynthesizer::ID surgeId;
        if (synth_->fromSynthSideId(paramId, surgeId)) {
            return synth_->getParameter01(surgeId);
        }
        return 0.0f;
    }

    void controlChange(int cc, int value) override {
        if (!synth_) return;
        synth_->channelController(0, cc, value);
    }

    void pitchBend(int value) override {
        if (!synth_) return;
        // SurgeSynthesizer counts the wheel from -8192 to 8191; the shared interface sends 0-16383, centre 8192
        synth_->pitchBend(0, value - 8192);
    }

    void programChange(int program) override {
        if (!synth_) return;
        synth_->programChange(0, program);
    }

    // --- Parameter metadata ---

    int getParameterCount() const override {
        return paramCount_;
    }

    // Name and range are read from the engine at every call: a list kept from the start showed the names of the first
    // oscillator and effect types for ever.
    const char* getParameterName(int paramId) const override {
        SurgeSynthesizer::ID surgeId;
        nameBuffer_[0] = 0;
        if (synth_ && paramId >= 0 && paramId < n_total_params && synth_->fromSynthSideId(paramId, surgeId)) {
            synth_->getParameterName(surgeId, nameBuffer_);
        }
        return nameBuffer_;
    }

    float getParameterMin(int paramId) const override { return meta(paramId).fmin; }
    float getParameterMax(int paramId) const override { return meta(paramId).fmax; }
    float getParameterDefault(int paramId) const override { return meta(paramId).fdefault; }

    /** Counts up when parameter names may have changed (oscillator or effect type, patch). */
    int getNamesGeneration() const { return namesGeneration_; }

    // --- Pictures for the panel, from the engine's own code. Called between audio blocks, on request only; every
    // --- oscillator, LFO and envelope here is a separate instance, as in Surge's own displays.

    /**
     * The fallback of SurgeStorage::load_wt for an oscillator without a wavetable of its own. Without it the table is
     * empty, and the wavetable oscillators read outside it and stop the whole module.
     */
    void fillEmptyWavetables() {
        for (int scene = 0; scene < n_scenes; scene++) {
            for (int osc = 0; osc < n_oscs; osc++) {
                OscillatorStorage& data = synth_->storage.getPatch().scene[scene].osc[osc];
                if (data.wt.n_tables > 0) continue;
                synth_->storage.load_wt_wt_mem(reinterpret_cast<const char*>(kMemoryWavetableWt), sizeof(kMemoryWavetableWt), &data.wt);
                data.wavetable_display_name = "Sin to Saw";
            }
        }
    }

    /** One short stretch of oscillator `osc` of `scene`, `count` values: OscillatorWaveformDisplay::paint. */
    std::vector<float> oscillatorPicture(int scene, int osc, int count) {
        std::vector<float> out;
        if (!synth_ || scene < 0 || scene >= n_scenes || osc < 0 || osc >= n_oscs || count < 2 || count > 4096) return out;
        SurgeStorage* storage = &synth_->storage;
        OscillatorStorage* oscdata = &storage->getPatch().scene[scene].osc[osc];
        auto tp = std::make_unique<pdata[]>(n_scene_params);
        auto unmodulated = std::make_unique<pdata[]>(n_scene_params);
        storage->getPatch().copy_scenedata(tp.get(), unmodulated.get(), scene);
        tp[oscdata->pitch.param_id_in_scene].f = 0;
        for (int i = 0; i < n_osc_params; i++) tp[oscdata->p[i].param_id_in_scene].i = oscdata->p[i].val.i;

        auto buffer = std::make_unique<unsigned char[]>(oscillator_buffer_size + 16);
        unsigned char* aligned = buffer.get() + (16 - (reinterpret_cast<uintptr_t>(buffer.get()) & 15)) % 16;
        Oscillator* display = spawn_osc(oscdata->type.val.i, storage, oscdata, tp.get(), tp.get(), aligned);
        if (!display) return out;
        if (!display->allow_display()) {
            display->~Oscillator();
            return out;
        }
        const float pitch = (90.15f - 48.f) + 12.0f * std::log2(storage->dsamplerate / 44100.0); // disp_pitch
        const int averagingWindow = 4;
        display->init(pitch, true, true);
        int blockPos = BLOCK_SIZE;
        float oscTmp alignas(16)[2][BLOCK_SIZE_OS];
        sst::filters::HalfRate::HalfRateFilter hr(6, true);
        hr.load_coefficients();
        hr.reset();
        out.reserve(count);
        for (int i = 0; i < count; i++) {
            if (blockPos >= BLOCK_SIZE) {
                display->process_block(pitch);
                std::memcpy(oscTmp[0], display->output, sizeof(oscTmp[0]));
                std::memcpy(oscTmp[1], display->output, sizeof(oscTmp[1]));
                hr.process_block_D2(oscTmp[0], oscTmp[1], BLOCK_SIZE_OS);
                blockPos = 0;
            }
            float val = 0.f;
            for (int j = 0; j < averagingWindow; ++j) val += oscTmp[0][blockPos++];
            out.push_back(val / averagingWindow);
        }
        display->~Oscillator();
        return out;
    }

    /**
     * LFO `lfo` (0-5 voice, 6-11 scene) from key down to after its release: LFOAndStepDisplay::paintWaveform.
     * The first value is the time drawn in seconds, then the levels (-1..1). Empty for Formula: this build has no Lua.
     */
    std::vector<float> lfoPicture(int scene, int lfo) {
        std::vector<float> out;
        if (!synth_ || scene < 0 || scene >= n_scenes || lfo < 0 || lfo >= n_lfos) return out;
        SurgeStorage* storage = &synth_->storage;
        SurgePatch& patch = storage->getPatch();
        LFOStorage* lfodata = &patch.scene[scene].lfo[lfo];
        if (lfodata->shape.val.i == lt_formula) return out;
        MSEGStorage* ms = &patch.msegs[scene][lfo];
        auto tp = std::make_unique<pdata[]>(n_scene_params);
        auto unmodulated = std::make_unique<pdata[]>(n_scene_params);
        patch.copy_scenedata(tp.get(), unmodulated.get(), scene);
        tp[lfodata->trigmode.param_id_in_scene].i = lm_keytrigger;

        float susTime = 0.5f;
        const float dahdTime = std::pow(2.0f, lfodata->delay.val.f) + std::pow(2.0f, lfodata->attack.val.f) +
                               std::pow(2.0f, lfodata->hold.val.f) + std::pow(2.0f, lfodata->decay.val.f);
        if (lfodata->shape.val.i == lt_mseg && ms->loopMode == MSEGStorage::GATED_LOOP &&
            ms->editMode == MSEGStorage::ENVELOPE && ms->loop_end >= 0) {
            susTime = std::max(0.5f, ms->segmentEnd[ms->loop_end] - dahdTime);
        }
        float totalEnvTime = dahdTime + std::min(std::pow(2.0f, lfodata->release.val.f), 4.f) + 0.5f;
        float rateInHz = std::pow(2.0, (double)lfodata->rate.val.f);
        if (lfodata->rate.temposync) rateInHz *= storage->temposyncratio;
        totalEnvTime = std::min(totalEnvTime, 50.f / rateInHz); // no more than 50 wavelengths

        auto display = std::make_unique<LFOModulationSource>();
        display->assign(storage, lfodata, tp.get(), 0, &patch.stepsequences[scene][lfo], ms, &patch.formulamods[scene][lfo], true);
        display->attack();
        const int totalSamples = std::max(256, (int)(totalEnvTime * storage->samplerate / BLOCK_SIZE));
        const int averagingWindow = (int)(totalSamples / 1000.0) + 1;
        int susCountdown = -1;
        out.reserve(totalSamples / averagingWindow + 2);
        out.push_back(totalSamples * storage->samplerate_inv * BLOCK_SIZE);
        for (int i = 0; i < totalSamples; i += averagingWindow) {
            float val = 0;
            for (int s = 0; s < averagingWindow; s++) {
                display->process_block();
                if (susCountdown < 0 && display->env_state == lfoeg_stuck) susCountdown = susTime * storage->samplerate / BLOCK_SIZE;
                else if (susCountdown == 0 && display->env_state == lfoeg_stuck) display->release();
                else if (susCountdown > 0) susCountdown--;
                val += display->get_output(0);
            }
            out.push_back(val / averagingWindow);
        }
        return out;
    }

    /**
     * Envelope `which` (0 amp, 1 filter) by ADSRModulationSource, the code a voice runs, in the mode the patch has:
     * key down for attack + decay + half a second, then the release. First the seconds drawn, then the seconds the key
     * is down, then the levels (0..1).
     */
    std::vector<float> envelopePicture(int scene, int which, int count) {
        std::vector<float> out;
        if (!synth_ || scene < 0 || scene >= n_scenes || which < 0 || which > 1 || count < 2 || count > 4096) return out;
        SurgeStorage* storage = &synth_->storage;
        ADSRStorage* adsr = &storage->getPatch().scene[scene].adsr[which];
        auto tp = std::make_unique<pdata[]>(n_scene_params);
        auto unmodulated = std::make_unique<pdata[]>(n_scene_params);
        storage->getPatch().copy_scenedata(tp.get(), unmodulated.get(), scene);
        const float held = std::pow(2.0f, adsr->a.val.f) + std::pow(2.0f, adsr->d.val.f) + 0.5f;
        const float total = held + std::pow(2.0f, adsr->r.val.f);
        const double blocksPerSecond = storage->samplerate / BLOCK_SIZE;
        const int totalBlocks = std::max(count, (int)(total * blocksPerSecond));
        const int releaseAt = (int)(held * blocksPerSecond);
        const int window = (totalBlocks + count - 1) / count; // rounded up: rounded down, a short release fell off the end
        SurgeVoiceState state = {};
        ADSRModulationSource display;
        display.init(storage, adsr, tp.get(), &state);
        display.attack();
        out.reserve(count + 2);
        out.push_back(window * count / blocksPerSecond);
        out.push_back(held);
        for (int i = 0; i < count; i++) {
            float val = 0;
            for (int s = 0; s < window; s++) {
                if (i * window + s == releaseAt) display.release();
                display.process_block();
                val += display.get_output(0);
            }
            out.push_back(val / window);
        }
        return out;
    }

    /** The 16 steps (-1..1) of the step sequencer of `lfo`, then loop start and loop end. */
    std::vector<float> stepsPicture(int scene, int lfo) const {
        std::vector<float> out;
        if (!synth_ || scene < 0 || scene >= n_scenes || lfo < 0 || lfo >= n_lfos) return out;
        const StepSequencerStorage& ss = synth_->storage.getPatch().stepsequences[scene][lfo];
        out.assign(ss.steps, ss.steps + n_stepseqsteps);
        out.push_back((float)ss.loop_start);
        out.push_back((float)ss.loop_end);
        return out;
    }

    bool handleCommand(const char* commandType, const uint8_t* data, int length) override {
        if (!synth_) return false;
        if (std::strcmp(commandType, "loadPatch") == 0 && data && length > 0) {
            // A whole .fxp file: drop its 60-byte VST2 program header, the same check as
            // SurgeSynthesizer::loadPatchByPath (CcnK / FPCh / cjs3); a bare "sub3" chunk passes as is
            if (length > 60 && std::memcmp(data, "CcnK", 4) == 0 && std::memcmp(data + 8, "FPCh", 4) == 0 &&
                std::memcmp(data + 16, "cjs3", 4) == 0) {
                data += 60;
                length -= 60;
            }
            synth_->loadRaw(data, length, true);
            fillEmptyWavetables();
            // The song's tempo once it is known; until then the tempo the patch was saved with, as Surge does without
            // a host; -1 when the patch has none
            const float tempo = synth_->storage.unstreamedTempo;
            setTempo(songTempo_ > 0.0 ? songTempo_ : tempo > 0.f ? tempo : 120.0);
            namesGeneration_++;
            return true;
        }
        // The tempo of the song, 4 bytes float (VSTBridgeSynth sends it to every synth, and again when it changes)
        if (std::strcmp(commandType, "setBPM") == 0 && length >= 4) {
            float bpm;
            std::memcpy(&bpm, data, sizeof(float));
            if (bpm > 0.0f && bpm < 999.0f && bpm != songTempo_) {
                songTempo_ = bpm;
                setTempo(bpm);
            }
            return true;
        }
        return false;
    }

#ifdef __EMSCRIPTEN__
    void processJS(uintptr_t outputLPtr, uintptr_t outputRPtr, int numSamples) {
        float* outL = reinterpret_cast<float*>(outputLPtr);
        float* outR = reinterpret_cast<float*>(outputRPtr);
        process(outL, outR, numSamples);
    }
#endif

    /** First id of the step values: after the engine parameters, 16 for each of the 12 LFOs of scene A, then scene B. */
    static constexpr int STEP_PARAM_BASE = 100000;

private:
    double songTempo_ = 0.0; // 0: never told

    /**
     * Surge leaves the tempo to its host. Never set, it is 0: synced times stand still, and a free-running LFO starts at
     * 0 * 1/0, which is not a number. That value then hung the oscillators or blew up the filters it modulated.
     * The song's tempo ("setBPM") takes the place of the patch's own as soon as the bridge has sent it.
     */
    void setTempo(double tempo) {
        synth_->time_data.tempo = tempo;
        synth_->time_data.timeSigNumerator = 4;
        synth_->time_data.timeSigDenominator = 4;
        synth_->resetStateFromTimeData();
    }

    parametermeta meta(int paramId) const {
        parametermeta pm = {};
        pm.fmax = 1.0f;
        SurgeSynthesizer::ID surgeId;
        if (synth_ && paramId >= 0 && paramId < n_total_params && synth_->fromSynthSideId(paramId, surgeId)) {
            synth_->getParameterMeta(surgeId, pm);
        }
        return pm;
    }

    /** The step a parameter id of STEP_PARAM_BASE and up stands for; null for every other id. */
    float* stepAt(int paramId) const {
        const int at = paramId - STEP_PARAM_BASE;
        if (!synth_ || at < 0 || at >= n_scenes * n_lfos * n_stepseqsteps) return nullptr;
        return &synth_->storage.getPatch().stepsequences[at / (n_lfos * n_stepseqsteps)][(at / n_stepseqsteps) % n_lfos].steps[at % n_stepseqsteps];
    }

    SurgeSynthesizer* synth_;
    WASMPluginLayer pluginLayer_;
    int blockSize_ = 32;
    int paramCount_ = 0;
    int namesGeneration_ = 0;
    mutable char nameBuffer_[256] = {};
};

} // namespace devilbox

// Explicit bindings instead of EXPORT_WASM_SYNTH_EXTENDED_EX, for the reason given in vital/VitalWASM.cpp: that macro
// leaves out the methods of the base class. Without getParameterName no knob found its parameter by name, and without
// handleCommand the 'loadPatch' command never reached loadRaw.
#ifdef __EMSCRIPTEN__
EMSCRIPTEN_BINDINGS(SurgeSynth_bindings) {
    using S = devilbox::SurgeSynth;
    emscripten::class_<S>("SurgeSynth")
        .constructor<>()
        .function("initialize", &S::initialize)
        .function("isInitialized", +[](const S& s) { return s.isInitialized(); })
        .function("getSampleRate", +[](const S& s) { return s.getSampleRate(); })
        .function("noteOn", &S::noteOn)
        .function("noteOff", &S::noteOff)
        .function("allNotesOff", &S::allNotesOff)
        .function("setParameter", &S::setParameter)
        .function("getParameter", &S::getParameter)
        .function("controlChange", &S::controlChange)
        .function("pitchBend", &S::pitchBend)
        .function("programChange", +[](S& s, int program) { s.programChange(program); })
        .function("getParameterCount", &S::getParameterCount)
        .function("getParameterName", +[](const S& s, int id) { return s.getParameterNameJS(id); })
        .function("getParameterMin", &S::getParameterMin)
        .function("getParameterMax", &S::getParameterMax)
        .function("getParameterDefault", &S::getParameterDefault)
        .function("handleCommand", +[](S& s, const std::string& type, emscripten::val data) { return s.handleCommandJS(type, data); })
        .function("getFullState", +[](const S& s) { return s.getFullStateJS(); })
        .function("loadFullState", +[](S& s, emscripten::val state) { s.loadFullStateJS(state); })
        .function("getNamesGeneration", &S::getNamesGeneration)
        // Pictures: 'oscillator' (scene, oscillator, values), 'lfo' (scene, lfo), 'envelope' (scene, 0 amp / 1 filter, values), 'steps' (scene, lfo)
        .function("picture", +[](S& s, const std::string& what, int scene, int index, int count) {
            const std::vector<float> values = what == "oscillator" ? s.oscillatorPicture(scene, index, count)
                : what == "lfo" ? s.lfoPicture(scene, index)
                : what == "envelope" ? s.envelopePicture(scene, index, count)
                : what == "steps" ? s.stepsPicture(scene, index) : std::vector<float>();
            auto arr = emscripten::val::global("Float32Array").new_(static_cast<unsigned>(values.size()));
            for (size_t i = 0; i < values.size(); i++) arr.set(i, values[i]);
            return arr;
        })
        .function("process", &S::processJS);
}
#endif
