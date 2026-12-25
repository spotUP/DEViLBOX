/*
 * ZynAddSubFX WASM Bridge
 * 
 * Wraps the ZynAddSubFX Master engine for use in DEViLBOX.
 * Parameter index layout (128 params, all 0-127 range unless noted):
 *
 *   0-9:   Global / Master
 *   10-29: ADDsynth global
 *   30-49: ADDsynth voice 0
 *   50-59: SUBsynth
 *   60-69: PADsynth
 *   70-79: Filter (global)
 *   80-89: Amplitude envelope
 *   90-99: Filter envelope
 *   100-109: Frequency envelope
 *   110-119: LFO (amp/freq/filter)
 *   120-127: Effects
 */

#include <cstdlib>
#include <cstring>
#include <cstdio>
#include <cmath>
#include <algorithm>
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <deque>
#include <functional>
#include <list>
#include <map>
#include <memory>
#include <mutex>
#include <set>
#include <string>
#include <thread>
#include <utility>
#include <vector>

// The editor's voice report (zasfx_get_voices below) reads the running note's envelopes and filter, which ZynAddSubFX keeps in
// private members (ADnote::NoteGlobalPar, ModFilter::baseFreq, Envelope::currentpoint). The vendored source lives outside this
// repository, so the bridge opens those classes for its own translation unit instead of patching the vendor tree.
#define private public
#define protected public
#include "Misc/Part.h"
#include "Synth/ADnote.h"
#include "Synth/ModFilter.h"
#include "Synth/Envelope.h"
#include "DSP/Filter.h"
#undef private
#undef protected

#include "Misc/Master.h"
#include "Misc/Part.h"
#include "Misc/Allocator.h"
#include "Misc/Util.h"
#include "Misc/Config.h"
#include "Misc/XMLwrapper.h"
#include "Params/ADnoteParameters.h"
#include "Params/SUBnoteParameters.h"
#include "Params/PADnoteParameters.h"
#include "Params/FilterParams.h"
#include "Params/EnvelopeParams.h"
#include "Params/LFOParams.h"
#include "Params/Controller.h"
#include "Synth/OscilGen.h"
#include "Effects/EffectMgr.h"
#include "globals.h"

using namespace zyn;

#define NUM_PARAMS 128

enum ZasfxParam {
    P_MASTER_VOLUME = 0, P_MASTER_KEYSHIFT = 1,
    P_PART_VOLUME = 2, P_PART_PANNING = 3,
    P_PART_VELSCALE = 4, P_PART_VELSENSE = 5,
    P_POLYPHONY = 6, P_PORTAMENTO_ENABLE = 7,
    P_PORTAMENTO_TIME = 8, P_PORTAMENTO_THRESH = 9,

    P_ADD_ENABLE = 10, P_ADD_VOLUME = 11,
    P_ADD_PANNING = 12, P_ADD_DETUNE = 13,
    P_ADD_COARSE_DETUNE = 14, P_ADD_BANDWIDTH = 15,
    P_ADD_STEREO = 16, P_ADD_PUNCH_STRENGTH = 17,
    P_ADD_PUNCH_TIME = 18, P_ADD_PUNCH_STRETCH = 19,

    // Voice 0: 30-49
    P_ADDV0_ENABLE = 30, P_ADDV0_VOLUME = 31,
    P_ADDV0_PANNING = 32, P_ADDV0_DETUNE = 33,
    P_ADDV0_COARSE_DETUNE = 34, P_ADDV0_OSCIL_SHAPE = 35,
    P_ADDV0_OSCIL_MAG0 = 36, P_ADDV0_OSCIL_MAG1 = 37,
    P_ADDV0_OSCIL_MAG2 = 38, P_ADDV0_OSCIL_MAG3 = 39,
    P_ADDV0_UNISON_SIZE = 40, P_ADDV0_UNISON_SPREAD = 41,
    P_ADDV0_UNISON_VIBRATO = 42, P_ADDV0_UNISON_VIBSPEED = 43,
    P_ADDV0_FM_TYPE = 44, P_ADDV0_FM_VOLUME = 45,
    P_ADDV0_FM_DAMP = 46, P_ADDV0_NOISE_TYPE = 47,
    P_ADDV0_FILTER_BYPASS = 48, P_ADDV0_DELAY = 49,

    P_SUB_ENABLE = 50, P_SUB_VOLUME = 51,
    P_SUB_PANNING = 52, P_SUB_BANDWIDTH = 53,
    P_SUB_BWSCALE = 54, P_SUB_DETUNE = 55,
    P_SUB_COARSE_DETUNE = 56, P_SUB_NUM_STAGES = 57,
    P_SUB_MAG_TYPE = 58, P_SUB_START = 59,

    P_PAD_ENABLE = 60, P_PAD_VOLUME = 61,
    P_PAD_PANNING = 62, P_PAD_DETUNE = 63,
    P_PAD_COARSE_DETUNE = 64, P_PAD_BANDWIDTH = 65,
    P_PAD_BW_SCALE = 66, P_PAD_QUALITY = 67,
    P_PAD_STEREO = 68, P_PAD_MODE = 69,

    P_FILTER_TYPE = 70, P_FILTER_SUBTYPE = 71,
    P_FILTER_CUTOFF = 72, P_FILTER_RESONANCE = 73,
    P_FILTER_STAGES = 74, P_FILTER_GAIN = 75,
    P_FILTER_TRACKING = 76, P_FILTER_CATEGORY = 77,
    P_FILTER_VELSCALE = 78, P_FILTER_VELFUNC = 79,

    P_AMPENV_ATTACK = 80, P_AMPENV_DECAY = 81,
    P_AMPENV_SUSTAIN = 82, P_AMPENV_RELEASE = 83,
    P_AMPENV_STRETCH = 84, P_AMPENV_LINEARIZE = 85,
    P_AMPENV_FORCED_RELEASE = 86, P_AMPENV_REPEATING = 87,
    P_AMPENV_A_VALUE = 88, P_AMPENV_D_VALUE = 89,

    P_FILTENV_ATTACK = 90, P_FILTENV_DECAY = 91,
    P_FILTENV_SUSTAIN = 92, P_FILTENV_RELEASE = 93,
    P_FILTENV_DEPTH = 94, P_FILTENV_A_VALUE = 95,
    P_FILTENV_D_VALUE = 96, P_FILTENV_R_VALUE = 97,
    P_FILTENV_STRETCH = 98, P_FILTENV_FORCED_RELEASE = 99,

    P_FREQENV_ATTACK = 100, P_FREQENV_RELEASE = 101,
    P_FREQENV_DEPTH = 102, P_FREQENV_A_VALUE = 103,
    P_FREQENV_R_VALUE = 104, P_FREQENV_STRETCH = 105,
    P_FREQENV_FORCED_RELEASE = 106,

    P_LFO_AMP_FREQ = 110, P_LFO_AMP_DEPTH = 111,
    P_LFO_AMP_DELAY = 112, P_LFO_AMP_TYPE = 113,
    P_LFO_FREQ_FREQ = 114, P_LFO_FREQ_DEPTH = 115,
    P_LFO_FREQ_DELAY = 116, P_LFO_FREQ_TYPE = 117,
    P_LFO_FILT_FREQ = 118, P_LFO_FILT_DEPTH = 119,

    P_EFX1_TYPE = 120, P_EFX1_PRESET = 121,
    P_EFX2_TYPE = 122, P_EFX2_PRESET = 123,
    P_EFX3_TYPE = 124, P_EFX3_PRESET = 125,
    P_REVERB_MIX = 126, P_ECHO_MIX = 127,
    P_REVERB_PRESET = 128,

    // Voice 1: 130-135 (essential params only)
    P_ADDV1_ENABLE = 130, P_ADDV1_VOLUME = 131,
    P_ADDV1_DETUNE = 132, P_ADDV1_COARSE_DETUNE = 133,
    P_ADDV1_OSCIL_SHAPE = 134,
    // Voice 2: 140-144
    P_ADDV2_ENABLE = 140, P_ADDV2_VOLUME = 141,
    P_ADDV2_DETUNE = 142, P_ADDV2_COARSE_DETUNE = 143,
    P_ADDV2_OSCIL_SHAPE = 144,
    // Voice 3: 150-154
    P_ADDV3_ENABLE = 150, P_ADDV3_VOLUME = 151,
    P_ADDV3_DETUNE = 152, P_ADDV3_COARSE_DETUNE = 153,
    P_ADDV3_OSCIL_SHAPE = 154,

    // SUBsynth harmonics: 160-175
    P_SUB_HMAG0 = 160, P_SUB_HMAG1 = 161, P_SUB_HMAG2 = 162,
    P_SUB_HMAG3 = 163, P_SUB_HMAG4 = 164, P_SUB_HMAG5 = 165,

    // Apply parameters trigger
    P_APPLY_PARAMS = 200,
};

struct ZasfxInstance {
    SYNTH_T synth;
    Config* config;
    Master* master;
    float*  tmpL;
    float*  tmpR;
    int     sampleRate;
    int     bufferSize;
    int     reverbPreset = 0; // kept here: the reverb unit exists only once its mix has left 0
    float   filtEnvSustain = 0.0f; // SUS knob, 0..127: the sustain as a share of the envelope depth
    bool    padStale = true;       // the PADsynth wavetables do not match its controls (or were never built)
    int     padRest = 0;           // samples since the last control turn that made them stale
};

// The filter envelope is ADSR_filter, whose sustain is fixed at the centre (converttofree: A_val -> D_val -> 64 -> R_val), so the SUS knob
// had nothing to write. The envelope is switched to free mode with the same four points, the sustain point at
// 64 + (peak - 64) * SUS: SUS 0 is the old behaviour (decays back to the centre), SUS 127 holds the peak.
static void syncFilterEnvelope(ZasfxInstance* inst, EnvelopeParams* env) {
    if (!env) return;
    const float peak = (float)env->PD_val - 64.0f;
    env->Pfreemode = true;
    env->Penvpoints = 4;
    env->Penvsustain = 2;
    env->Penvval[0] = env->PA_val;
    env->envdt[1] = env->A_dt;
    env->Penvval[1] = env->PD_val;
    env->envdt[2] = env->D_dt;
    env->Penvval[2] = (unsigned char)(64.0f + peak * inst->filtEnvSustain / 127.0f + 0.5f);
    env->envdt[3] = env->R_dt;
    env->Penvval[3] = env->PR_val;
}

static inline Part* getPart(ZasfxInstance* inst) {
    return inst->master->part[0];
}
static inline ADnoteParameters* getAD(ZasfxInstance* inst) {
    return getPart(inst)->kit[0].adpars;
}
static inline SUBnoteParameters* getSUB(ZasfxInstance* inst) {
    return getPart(inst)->kit[0].subpars;
}
static inline PADnoteParameters* getPAD(ZasfxInstance* inst) {
    return getPart(inst)->kit[0].padpars;
}
static inline unsigned char clamp127(float v) {
    if (v < 0.0f) return 0;
    if (v > 127.0f) return 127;
    return (unsigned char)(v + 0.5f);
}
// Convert 0-127 to 0.0-1.0 float
static inline float norm127(float v) {
    return (v < 0.0f) ? 0.0f : (v > 127.0f) ? 1.0f : v / 127.0f;
}
// ADDsynth and SUBsynth part volumes are DECIBELS in ZynAddSubFX 3.x. The bridge used to store the knob's 0..1 there, so the whole
// knob moved the level by 1 dB. The slope is Zyn's own knob law (60 dB per 96 steps); the anchor is the level the default knob
// (0.8) always had, 0.8 dB, so an instrument that never touched the knob keeps its level.
static constexpr float VOL_ANCHOR_STEP = 101.6f, VOL_ANCHOR_DB = 0.8f, VOL_DB_PER_STEP = 60.0f / 96.0f;
static inline float volumeDb(float v) {
    const float x = (v < 0.0f) ? 0.0f : (v > 127.0f) ? 127.0f : v;
    return VOL_ANCHOR_DB + (x - VOL_ANCHOR_STEP) * VOL_DB_PER_STEP;
}
static inline float volumeStep(float db) {
    const float x = VOL_ANCHOR_STEP + (db - VOL_ANCHOR_DB) / VOL_DB_PER_STEP;
    return (x < 0.0f) ? 0.0f : (x > 127.0f) ? 127.0f : x;
}
// ADDsynth voice volumes are decibels too, on Zyn's own voice law of 60 dB per 127 steps, whose lowest value, exactly -60 dB, is
// silence (ADnote.cpp). The anchor is the level the default knob of voice 1 (full) always had, 1 dB.
static constexpr float VOICE_FULL_DB = 1.0f, VOICE_OFF_DB = -60.0f, VOICE_DB_PER_STEP = 60.0f / 127.0f;
static inline float voiceDb(float v) {
    if (v <= 0.0f) return VOICE_OFF_DB;
    return VOICE_FULL_DB + (((v > 127.0f) ? 127.0f : v) - 127.0f) * VOICE_DB_PER_STEP;
}
// A voice that is off reads 0, whatever its volume field holds.
static inline float voiceStep(const ADnoteVoiceParam* voice) {
    if (!voice || !voice->Enabled || voice->volume <= VOICE_OFF_DB) return 0.0f;
    const float x = 127.0f + (voice->volume - VOICE_FULL_DB) / VOICE_DB_PER_STEP;
    return (x < 0.0f) ? 0.0f : (x > 127.0f) ? 127.0f : x;
}
// Turning a voice up switches it on. Turning it to 0 only silences it: other voices may use it as their modulator.
static inline void setVoiceVolume(ADnoteVoiceParam& voice, float v) {
    voice.volume = voiceDb(v);
    if (v > 0.0f) voice.Enabled = 1;
}
// PADsynth plays wavetables that only applyparameters() builds. A build is far longer than an audio block, so a turn of the
// knobs only marks them stale; zasfx_process builds once, when the knobs have rested.
static inline void padTurned(ZasfxInstance* inst) { inst->padStale = true; inst->padRest = 0; }
static void buildPad(ZasfxInstance* inst) {
    if (!getPart(inst)->kit[0].Ppadenabled || !getPAD(inst)) return;
    getPAD(inst)->applyparameters();
    inst->padStale = false;
}
// Envelope times are SECONDS in ZynAddSubFX 3.x (EnvelopeParams::A_dt, D_dt, R_dt are floats, 0..41 s); the editor's 0..127 scale
// is Zyn's own time law dTREAL: (2^(v / 127 * 12) - 1) / 100 s. The bridge used to store the raw 0..127 as whole seconds, so the
// default amplitude attack (0.01 -> 1.27) became 1 s and the release (0.5 -> 64) 64 s.
static inline float envSeconds(float v) {
    const float x = (v < 0.0f) ? 0.0f : (v > 127.0f) ? 127.0f : v;
    return (powf(2.0f, x / 127.0f * 12.0f) - 1.0f) / 100.0f;
}

extern "C" {

void* zasfx_create(int sampleRate) {
    auto* inst = new ZasfxInstance();
    inst->sampleRate = sampleRate;
    inst->synth.samplerate = sampleRate;
    inst->synth.buffersize = 256;
    inst->synth.oscilsize  = 1024;
    inst->synth.alias();
    inst->bufferSize = inst->synth.buffersize;
    inst->config = new Config();
    inst->master = new Master(inst->synth, inst->config);
    inst->master->defaults();
    inst->master->partonoff(0, 1);
    Part* part = getPart(inst);
    part->kit[0].Padenabled = 1;
    // Allocate SUBsynth and PADsynth params (Part constructor only creates ADDsynth)
    if (!part->kit[0].subpars)
        part->kit[0].subpars = new SUBnoteParameters(&inst->master->time);
    if (!part->kit[0].padpars)
        part->kit[0].padpars = new PADnoteParameters(inst->synth, inst->master->fft, &inst->master->time);
    inst->master->applyparameters();
    syncFilterEnvelope(inst, getAD(inst)->GlobalPar.FilterEnvelope);
    inst->master->initialize_rt();
    // Boost master volume from default -6.67dB to 0dB
    inst->master->Volume = 0.0f;
    inst->tmpL = new float[inst->bufferSize];
    inst->tmpR = new float[inst->bufferSize];
    return (void*)inst;
}

void zasfx_destroy(void* ptr) {
    if (!ptr) return;
    auto* inst = (ZasfxInstance*)ptr;
    delete inst->master;
    delete inst->config;
    delete[] inst->tmpL;
    delete[] inst->tmpR;
    delete inst;
}

void zasfx_process(void* ptr, float* left, float* right, int nframes) {
    if (!ptr) return;
    auto* inst = (ZasfxInstance*)ptr;
    if (inst->padStale && getPart(inst)->kit[0].Ppadenabled) {
        inst->padRest += nframes;
        if (inst->padRest >= inst->sampleRate / 10) buildPad(inst);
    }
    int remaining = nframes;
    int offset = 0;
    while (remaining > 0) {
        int chunk = (remaining > inst->bufferSize) ? inst->bufferSize : remaining;
        inst->master->GetAudioOutSamples(chunk, inst->sampleRate,
                                          inst->tmpL, inst->tmpR);
        memcpy(left + offset, inst->tmpL, chunk * sizeof(float));
        memcpy(right + offset, inst->tmpR, chunk * sizeof(float));
        offset += chunk;
        remaining -= chunk;
    }
}

void zasfx_note_on(void* ptr, int note, int velocity) {
    if (!ptr) return;
    auto* inst = (ZasfxInstance*)ptr;
    // Without any table the note would be silent; with an old one it plays that until the knobs rest.
    if (inst->padStale && getPAD(inst) && !getPAD(inst)->sample[0].smp) buildPad(inst);
    inst->master->noteOn(0, (note_t)note, (char)velocity);
}

void zasfx_note_off(void* ptr, int note) {
    if (!ptr) return;
    auto* inst = (ZasfxInstance*)ptr;
    // Release the note through the engine: the amplitude and filter envelopes run their release stage (forced release is on, so
    // the release always plays out). This used to call Part::cleanup(), which kills every voice at once: the release knob and the
    // release stage of both envelopes never sounded.
    inst->master->noteOff(0, (note_t)note);
}

void zasfx_all_notes_off(void* ptr) {
    if (!ptr) return;
    auto* inst = (ZasfxInstance*)ptr;
    inst->master->ShutUp();
}

// Live voice report for the editor curves (src/engine/voiceStatus/wasmVoiceStatus.ts): 8 floats per sounding ADDsynth note.
//   note, amplitude stage, amplitude level 0..1 (the envelope's dB value through env_dB2rap), seconds since note on,
//   filter cutoff in Hz (base + velocity + filter envelope + key tracking, in octaves around 1 kHz, as ModFilter::update adds them),
//   filter envelope level 0..1 ((octaves + 6) / 12, the scale Envelope::watch uses), 0 (no LFO in the editor), filter envelope stage.
// Stage codes: 0 attack 1 decay 2 sustain 3 release 4 off. Mid-flight the report is read without advancing any smoothing.
static float zasfxEnvStage(const Envelope* e) {
    if (!e || e->envfinish) return 4.0f;
    if (e->keyreleased) return 3.0f;
    if (e->currentpoint <= 1) return 0.0f;
    if (e->currentpoint == 2) return 1.0f;
    return 2.0f;
}

// The envelope's current output in its own units (dB for the amplitude envelope, octaves for the filter envelope). A forced
// release (Envelope::envout) interpolates from the value at key off without storing it in envoutval, so it is replayed here.
static float zasfxEnvValue(const Envelope* e) {
    if (e->envfinish) return e->envval[e->envpoints - 1];
    if (e->keyreleased && e->forcedrelease) {
        const int ri = (e->envsustain < 0) ? (e->envpoints - 1) : (e->envsustain + 1);
        return e->envoutval + (e->envval[ri] - e->envoutval) * e->t;
    }
    return e->envoutval;
}

int zasfx_get_voices(void* ptr, float* out, int maxVoices) {
    if (!ptr || !out || maxVoices < 1) return 0;
    auto* inst = (ZasfxInstance*)ptr;
    Part* part = getPart(inst);
    int n = 0;
    for (auto& d : part->notePool.activeDesc()) {
        if (n >= maxVoices) break;
        for (auto& s : part->notePool.activeNotes(d)) {
            if (!s.note) continue;
            ADnote* note = dynamic_cast<ADnote*>(s.note);
            if (!note) continue;
            const ADnote::Global& g = note->NoteGlobalPar;
            float* r = out + 8 * n;
            const float ampStage = zasfxEnvStage(g.AmpEnvelope);
            r[0] = (float)d.note;
            r[1] = ampStage;
            r[2] = ampStage == 4.0f ? 0.0f : EnvelopeParams::env_dB2rap(zasfxEnvValue(g.AmpEnvelope));
            r[3] = (float)d.age * inst->synth.dt();
            float octaves = 0.0f, filterLevel = 0.5f;
            if (g.Filter) octaves += g.Filter->baseFreq.next_value + g.Filter->sense.next_value + g.Filter->tracking.next_value;
            if (g.FilterEnvelope) { const float oct = zasfxEnvValue(g.FilterEnvelope); octaves += oct; filterLevel = (oct + 6.0f) / 12.0f; }
            r[4] = Filter::getrealfreq(octaves);
            r[5] = filterLevel;
            r[6] = 0.0f;
            r[7] = zasfxEnvStage(g.FilterEnvelope);
            ++n;
            break;
        }
    }
    return n;
}

int zasfx_get_num_params(void) {
    return NUM_PARAMS;
}

void zasfx_set_param(void* ptr, int index, float value) {
    if (!ptr) return;
    auto* inst = (ZasfxInstance*)ptr;
    Part* part = getPart(inst);
    ADnoteParameters* ad = getAD(inst);
    SUBnoteParameters* sub = getSUB(inst);
    PADnoteParameters* pad = getPAD(inst);
    unsigned char v = clamp127(value);

    switch (index) {
    // === Global (0-9) ===
    case P_MASTER_VOLUME: inst->master->Volume = norm127(value); break;
    case P_MASTER_KEYSHIFT: inst->master->setPkeyshift((char)v); break;
    case P_PART_VOLUME: part->Volume = norm127(value); break;
    case P_PART_PANNING: part->Ppanning = v; break;
    case P_PART_VELSCALE: part->Pvelsns = v; break;
    case P_PART_VELSENSE: part->Pveloffs = v; break;
    case P_POLYPHONY: part->Ppolymode = (v > 0) ? 1 : 0; break;
    case P_PORTAMENTO_ENABLE: part->ctl.portamento.portamento = (v > 63) ? 1 : 0; break;
    case P_PORTAMENTO_TIME: part->ctl.portamento.time = v; break;
    case P_PORTAMENTO_THRESH: part->ctl.portamento.pitchthresh = v; break;

    // === ADDsynth Global (10-29) ===
    case P_ADD_ENABLE: part->kit[0].Padenabled = (v > 0) ? 1 : 0; break;
    case P_ADD_VOLUME: if (ad) ad->GlobalPar.Volume = volumeDb(value); break;
    case P_ADD_PANNING: if (ad) ad->GlobalPar.PPanning = v; break;
    case P_ADD_DETUNE: if (ad) ad->GlobalPar.PDetune = (unsigned short)value; break;
    case P_ADD_COARSE_DETUNE: if (ad) ad->GlobalPar.PCoarseDetune = (unsigned short)value; break;
    case P_ADD_BANDWIDTH: if (ad) ad->GlobalPar.PBandwidth = v; break;
    case P_ADD_STEREO: if (ad) ad->GlobalPar.PStereo = (v > 63); break;
    case P_ADD_PUNCH_STRENGTH: if (ad) ad->GlobalPar.PPunchStrength = v; break;
    case P_ADD_PUNCH_TIME: if (ad) ad->GlobalPar.PPunchTime = v; break;
    case P_ADD_PUNCH_STRETCH: if (ad) ad->GlobalPar.PPunchStretch = v; break;

    // === ADDsynth Voice 0 (30-49) ===
    case P_ADDV0_ENABLE: if (ad) ad->VoicePar[0].Enabled = (v > 0) ? 1 : 0; break;
    case P_ADDV0_VOLUME: if (ad) setVoiceVolume(ad->VoicePar[0], value); break;
    case P_ADDV0_PANNING: if (ad) ad->VoicePar[0].PPanning = v; break;
    case P_ADDV0_DETUNE: if (ad) ad->VoicePar[0].PDetune = (unsigned short)value; break;
    case P_ADDV0_COARSE_DETUNE: if (ad) ad->VoicePar[0].PCoarseDetune = (unsigned short)value; break;
    case P_ADDV0_OSCIL_SHAPE:
        if (ad && ad->VoicePar[0].OscilGn) ad->VoicePar[0].OscilGn->Pcurrentbasefunc = v;
        break;
    case P_ADDV0_OSCIL_MAG0:
        if (ad && ad->VoicePar[0].OscilGn) ad->VoicePar[0].OscilGn->Phmag[0] = v;
        break;
    case P_ADDV0_OSCIL_MAG1:
        if (ad && ad->VoicePar[0].OscilGn) ad->VoicePar[0].OscilGn->Phmag[1] = v;
        break;
    case P_ADDV0_OSCIL_MAG2:
        if (ad && ad->VoicePar[0].OscilGn) ad->VoicePar[0].OscilGn->Phmag[2] = v;
        break;
    case P_ADDV0_OSCIL_MAG3:
        if (ad && ad->VoicePar[0].OscilGn) ad->VoicePar[0].OscilGn->Phmag[3] = v;
        break;
    case P_ADDV0_UNISON_SIZE: if (ad) ad->VoicePar[0].Unison_size = (v < 1) ? 1 : v; break;
    case P_ADDV0_UNISON_SPREAD: if (ad) ad->VoicePar[0].Unison_frequency_spread = v; break;
    case P_ADDV0_UNISON_VIBRATO: if (ad) ad->VoicePar[0].Unison_vibratto = v; break;
    case P_ADDV0_UNISON_VIBSPEED: if (ad) ad->VoicePar[0].Unison_vibratto_speed = v; break;
    case P_ADDV0_FM_TYPE:
        if (ad) ad->VoicePar[0].PFMEnabled = static_cast<FMTYPE>((int)value);
        break;
    case P_ADDV0_FM_VOLUME: if (ad) ad->VoicePar[0].FMvolume = norm127(value); break;
    case P_ADDV0_FM_DAMP: if (ad) ad->VoicePar[0].PFMVolumeDamp = v; break;
    case P_ADDV0_NOISE_TYPE: if (ad) ad->VoicePar[0].Type = v; break;
    case P_ADDV0_FILTER_BYPASS: if (ad) ad->VoicePar[0].Pfilterbypass = (v > 63) ? 1 : 0; break;
    case P_ADDV0_DELAY: if (ad) ad->VoicePar[0].PDelay = v; break;

    // === SUBsynth (50-59) ===
    case P_SUB_ENABLE: part->kit[0].Psubenabled = (v > 0) ? 1 : 0; break;
    case P_SUB_VOLUME: if (sub) sub->Volume = volumeDb(value); break;
    case P_SUB_PANNING: if (sub) sub->PPanning = v; break;
    case P_SUB_BANDWIDTH: if (sub) sub->Pbandwidth = v; break;
    case P_SUB_BWSCALE: if (sub) sub->Pbwscale = v; break;
    case P_SUB_DETUNE: if (sub) sub->PDetune = (unsigned short)value; break;
    case P_SUB_COARSE_DETUNE: if (sub) sub->PCoarseDetune = (unsigned short)value; break;
    case P_SUB_NUM_STAGES: if (sub) sub->Pnumstages = v; break;
    case P_SUB_MAG_TYPE: if (sub) sub->Phmagtype = v; break;
    case P_SUB_START: if (sub) sub->Pstart = v; break;

    // === PADsynth (60-69) ===
    case P_PAD_ENABLE: if (pad) part->kit[0].Ppadenabled = (v > 0) ? 1 : 0; break;
    case P_PAD_VOLUME: if (pad) pad->PVolume = v; break;
    case P_PAD_PANNING: if (pad) pad->PPanning = v ? v : 1; break; // 0 is Zyn's random panning, 1 is hard left
    case P_PAD_DETUNE: if (pad) pad->PDetune = (unsigned short)value; break;
    case P_PAD_COARSE_DETUNE: if (pad) pad->PCoarseDetune = (unsigned short)value; break;
    case P_PAD_BANDWIDTH: // Zyn's scale is 0..1000; the raw 0..127 written here before spanned less than one cent
        if (pad) {
            const unsigned int bandwidth = (unsigned int)(norm127(value) * 1000.0f + 0.5f);
            if (pad->Pbandwidth != bandwidth) { pad->Pbandwidth = bandwidth; padTurned(inst); }
        }
        break;
    case P_PAD_BW_SCALE: if (pad && pad->Pbwscale != v) { pad->Pbwscale = v; padTurned(inst); } break;
    case P_PAD_QUALITY: if (pad && pad->Pquality.samplesize != v) { pad->Pquality.samplesize = v; padTurned(inst); } break;
    case P_PAD_STEREO: if (pad) pad->PStereo = (v > 63); break;
    case P_PAD_MODE:
        if (pad) {
            const auto before = pad->Pmode;
            int m = (int)value;
            if (m == 0) pad->Pmode = PADnoteParameters::pad_mode::bandwidth;
            else if (m == 1) pad->Pmode = PADnoteParameters::pad_mode::discrete;
            else pad->Pmode = PADnoteParameters::pad_mode::continous;
            if (pad->Pmode != before) padTurned(inst);
        }
        break;

    // === Filter (70-79) — uses float members ===
    case P_FILTER_TYPE:
        if (ad && ad->GlobalPar.GlobalFilter) ad->GlobalPar.GlobalFilter->Ptype = v;
        break;
    case P_FILTER_SUBTYPE:
        if (ad && ad->GlobalPar.GlobalFilter) ad->GlobalPar.GlobalFilter->Pcategory = v;
        break;
    case P_FILTER_CUTOFF:
        if (ad && ad->GlobalPar.GlobalFilter) {
            // Map 0-127 to ~20Hz-20kHz log scale
            float hz = 20.0f * powf(1000.0f, value / 127.0f);
            ad->GlobalPar.GlobalFilter->basefreq = hz;
        }
        break;
    case P_FILTER_RESONANCE:
        if (ad && ad->GlobalPar.GlobalFilter) {
            // Zyn's own law (FilterParams::baseqFromOldPq): Q 0.1 .. 999. A linear 0..10 reached Q = 0 at the bottom of the knob,
            // which divides by zero in the two-pole filters (alpha = sin(w) / (2 Q)).
            ad->GlobalPar.GlobalFilter->baseq = FilterParams::baseqFromOldPq((int)(v));
        }
        break;
    case P_FILTER_STAGES:
        if (ad && ad->GlobalPar.GlobalFilter) ad->GlobalPar.GlobalFilter->Pstages = v;
        break;
    case P_FILTER_GAIN:
        if (ad && ad->GlobalPar.GlobalFilter) {
            ad->GlobalPar.GlobalFilter->gain = (value - 64.0f) / 64.0f * 30.0f;
        }
        break;
    case P_FILTER_TRACKING:
        if (ad && ad->GlobalPar.GlobalFilter) {
            ad->GlobalPar.GlobalFilter->freqtracking = (value - 64.0f) / 64.0f * 100.0f;
        }
        break;
    case P_FILTER_CATEGORY:
        if (ad && ad->GlobalPar.GlobalFilter) ad->GlobalPar.GlobalFilter->Pcategory = v;
        break;
    case P_FILTER_VELSCALE: if (ad) ad->GlobalPar.PFilterVelocityScale = v; break;
    case P_FILTER_VELFUNC: if (ad) ad->GlobalPar.PFilterVelocityScaleFunction = v; break;

    // === Amplitude Envelope (80-89) ===
    case P_AMPENV_ATTACK: if (ad && ad->GlobalPar.AmpEnvelope) ad->GlobalPar.AmpEnvelope->A_dt = envSeconds(value); break;
    case P_AMPENV_DECAY: if (ad && ad->GlobalPar.AmpEnvelope) ad->GlobalPar.AmpEnvelope->D_dt = envSeconds(value); break;
    case P_AMPENV_SUSTAIN: if (ad && ad->GlobalPar.AmpEnvelope) ad->GlobalPar.AmpEnvelope->PS_val = v; break;
    case P_AMPENV_RELEASE: if (ad && ad->GlobalPar.AmpEnvelope) ad->GlobalPar.AmpEnvelope->R_dt = envSeconds(value); break;
    case P_AMPENV_STRETCH: if (ad && ad->GlobalPar.AmpEnvelope) ad->GlobalPar.AmpEnvelope->Penvstretch = v; break;
    case P_AMPENV_LINEARIZE: if (ad && ad->GlobalPar.AmpEnvelope) ad->GlobalPar.AmpEnvelope->Plinearenvelope = (v > 63) ? 1 : 0; break;
    case P_AMPENV_FORCED_RELEASE: if (ad && ad->GlobalPar.AmpEnvelope) ad->GlobalPar.AmpEnvelope->Pforcedrelease = (v > 63) ? 1 : 0; break;
    case P_AMPENV_REPEATING: if (ad && ad->GlobalPar.AmpEnvelope) ad->GlobalPar.AmpEnvelope->Prepeating = (v > 63) ? 1 : 0; break;
    case P_AMPENV_A_VALUE: if (ad && ad->GlobalPar.AmpEnvelope) ad->GlobalPar.AmpEnvelope->PA_val = v; break;
    case P_AMPENV_D_VALUE: if (ad && ad->GlobalPar.AmpEnvelope) ad->GlobalPar.AmpEnvelope->PD_val = v; break;

    // === Filter Envelope (90-99) ===
    case P_FILTENV_ATTACK: if (ad && ad->GlobalPar.FilterEnvelope) { ad->GlobalPar.FilterEnvelope->A_dt = envSeconds(value); syncFilterEnvelope(inst, ad->GlobalPar.FilterEnvelope); } break;
    case P_FILTENV_DECAY: if (ad && ad->GlobalPar.FilterEnvelope) { ad->GlobalPar.FilterEnvelope->D_dt = envSeconds(value); syncFilterEnvelope(inst, ad->GlobalPar.FilterEnvelope); } break;
    case P_FILTENV_SUSTAIN: inst->filtEnvSustain = (float)v; if (ad && ad->GlobalPar.FilterEnvelope) syncFilterEnvelope(inst, ad->GlobalPar.FilterEnvelope); break;
    case P_FILTENV_RELEASE: if (ad && ad->GlobalPar.FilterEnvelope) { ad->GlobalPar.FilterEnvelope->R_dt = envSeconds(value); syncFilterEnvelope(inst, ad->GlobalPar.FilterEnvelope); } break;
    // The filter envelope (ADSR_filter) runs A_val -> D_val -> 64 (sustain, the centre) -> R_val in octaves; the peak is D_val.
    // ENV AMT used to write R_val, the value the cutoff releases TO. 0..127 now sets the peak from the centre (64) up to +6 octaves.
    case P_FILTENV_DEPTH: if (ad && ad->GlobalPar.FilterEnvelope) { ad->GlobalPar.FilterEnvelope->PD_val = (unsigned char)(64.0f + norm127(value) * 63.0f + 0.5f); syncFilterEnvelope(inst, ad->GlobalPar.FilterEnvelope); } break;
    case P_FILTENV_A_VALUE: if (ad && ad->GlobalPar.FilterEnvelope) ad->GlobalPar.FilterEnvelope->PA_val = v; break;
    case P_FILTENV_D_VALUE: if (ad && ad->GlobalPar.FilterEnvelope) ad->GlobalPar.FilterEnvelope->PD_val = v; break;
    case P_FILTENV_R_VALUE: if (ad && ad->GlobalPar.FilterEnvelope) ad->GlobalPar.FilterEnvelope->PR_val = v; break;
    case P_FILTENV_STRETCH: if (ad && ad->GlobalPar.FilterEnvelope) ad->GlobalPar.FilterEnvelope->Penvstretch = v; break;
    case P_FILTENV_FORCED_RELEASE: if (ad && ad->GlobalPar.FilterEnvelope) ad->GlobalPar.FilterEnvelope->Pforcedrelease = (v > 63) ? 1 : 0; break;

    // === Frequency Envelope (100-109) ===
    case P_FREQENV_ATTACK: if (ad && ad->GlobalPar.FreqEnvelope) ad->GlobalPar.FreqEnvelope->A_dt = envSeconds(value); break;
    case P_FREQENV_RELEASE: if (ad && ad->GlobalPar.FreqEnvelope) ad->GlobalPar.FreqEnvelope->R_dt = envSeconds(value); break;
    case P_FREQENV_DEPTH: if (ad && ad->GlobalPar.FreqEnvelope) ad->GlobalPar.FreqEnvelope->PA_val = v; break;
    case P_FREQENV_A_VALUE: if (ad && ad->GlobalPar.FreqEnvelope) ad->GlobalPar.FreqEnvelope->PA_val = v; break;
    case P_FREQENV_R_VALUE: if (ad && ad->GlobalPar.FreqEnvelope) ad->GlobalPar.FreqEnvelope->PR_val = v; break;
    case P_FREQENV_STRETCH: if (ad && ad->GlobalPar.FreqEnvelope) ad->GlobalPar.FreqEnvelope->Penvstretch = v; break;
    case P_FREQENV_FORCED_RELEASE: if (ad && ad->GlobalPar.FreqEnvelope) ad->GlobalPar.FreqEnvelope->Pforcedrelease = (v > 63) ? 1 : 0; break;

    // === LFO (110-119) ===
    case P_LFO_AMP_FREQ: if (ad && ad->GlobalPar.AmpLfo) ad->GlobalPar.AmpLfo->freq = value; break;
    case P_LFO_AMP_DEPTH: if (ad && ad->GlobalPar.AmpLfo) ad->GlobalPar.AmpLfo->Pintensity = v; break;
    case P_LFO_AMP_DELAY: if (ad && ad->GlobalPar.AmpLfo) ad->GlobalPar.AmpLfo->delay = v; break;
    case P_LFO_AMP_TYPE: if (ad && ad->GlobalPar.AmpLfo) ad->GlobalPar.AmpLfo->PLFOtype = v; break;
    case P_LFO_FREQ_FREQ: if (ad && ad->GlobalPar.FreqLfo) ad->GlobalPar.FreqLfo->freq = value; break;
    case P_LFO_FREQ_DEPTH: if (ad && ad->GlobalPar.FreqLfo) ad->GlobalPar.FreqLfo->Pintensity = v; break;
    case P_LFO_FREQ_DELAY: if (ad && ad->GlobalPar.FreqLfo) ad->GlobalPar.FreqLfo->delay = v; break;
    case P_LFO_FREQ_TYPE: if (ad && ad->GlobalPar.FreqLfo) ad->GlobalPar.FreqLfo->PLFOtype = v; break;
    case P_LFO_FILT_FREQ: if (ad && ad->GlobalPar.FilterLfo) ad->GlobalPar.FilterLfo->freq = value; break;
    case P_LFO_FILT_DEPTH: if (ad && ad->GlobalPar.FilterLfo) ad->GlobalPar.FilterLfo->Pintensity = v; break;

    // === Effects (120-127) ===
    case P_EFX1_TYPE: if (part->partefx[0]) part->partefx[0]->changeeffectrt((int)value); break;
    case P_EFX1_PRESET: if (part->partefx[0]) part->partefx[0]->changepresetrt((unsigned char)value); break;
    case P_EFX2_TYPE: if (part->partefx[1]) part->partefx[1]->changeeffectrt((int)value); break;
    case P_EFX2_PRESET: if (part->partefx[1]) part->partefx[1]->changepresetrt((unsigned char)value); break;
    case P_EFX3_TYPE: if (part->partefx[2]) part->partefx[2]->changeeffectrt((int)value); break;
    case P_EFX3_PRESET: if (part->partefx[2]) part->partefx[2]->changepresetrt((unsigned char)value); break;
    // System effect 0 is empty after Master::defaults(), so the mix alone sent the part into nothing.
    case P_REVERB_MIX: {
        EffectMgr* fx = inst->master->sysefx[0];
        if (v > 0 && fx->geteffect() == 0) {
            fx->changeeffectrt(1); // 1 = Reverb
            fx->changepresetrt((unsigned char)inst->reverbPreset);
        }
        inst->master->setPsysefxvol(0, 0, (char)v);
        break;
    }
    case P_REVERB_PRESET:
        inst->reverbPreset = (int)value;
        if (inst->master->sysefx[0]->geteffect() == 1) inst->master->sysefx[0]->changepresetrt((unsigned char)inst->reverbPreset);
        break;
    case P_ECHO_MIX: inst->master->setPsysefxvol(0, 1, (char)v); break;

    // === ADDsynth Voice 1 (130-134) ===
    case P_ADDV1_ENABLE: if (ad) ad->VoicePar[1].Enabled = (v > 0) ? 1 : 0; break;
    case P_ADDV1_VOLUME: if (ad) setVoiceVolume(ad->VoicePar[1], value); break;
    case P_ADDV1_DETUNE: if (ad) ad->VoicePar[1].PDetune = (unsigned short)value; break;
    case P_ADDV1_COARSE_DETUNE: if (ad) ad->VoicePar[1].PCoarseDetune = (unsigned short)value; break;
    case P_ADDV1_OSCIL_SHAPE:
        if (ad && ad->VoicePar[1].OscilGn) ad->VoicePar[1].OscilGn->Pcurrentbasefunc = v;
        break;
    // === ADDsynth Voice 2 (140-144) ===
    case P_ADDV2_ENABLE: if (ad) ad->VoicePar[2].Enabled = (v > 0) ? 1 : 0; break;
    case P_ADDV2_VOLUME: if (ad) setVoiceVolume(ad->VoicePar[2], value); break;
    case P_ADDV2_DETUNE: if (ad) ad->VoicePar[2].PDetune = (unsigned short)value; break;
    case P_ADDV2_COARSE_DETUNE: if (ad) ad->VoicePar[2].PCoarseDetune = (unsigned short)value; break;
    case P_ADDV2_OSCIL_SHAPE:
        if (ad && ad->VoicePar[2].OscilGn) ad->VoicePar[2].OscilGn->Pcurrentbasefunc = v;
        break;
    // === ADDsynth Voice 3 (150-154) ===
    case P_ADDV3_ENABLE: if (ad) ad->VoicePar[3].Enabled = (v > 0) ? 1 : 0; break;
    case P_ADDV3_VOLUME: if (ad) setVoiceVolume(ad->VoicePar[3], value); break;
    case P_ADDV3_DETUNE: if (ad) ad->VoicePar[3].PDetune = (unsigned short)value; break;
    case P_ADDV3_COARSE_DETUNE: if (ad) ad->VoicePar[3].PCoarseDetune = (unsigned short)value; break;
    case P_ADDV3_OSCIL_SHAPE:
        if (ad && ad->VoicePar[3].OscilGn) ad->VoicePar[3].OscilGn->Pcurrentbasefunc = v;
        break;

    // === SUBsynth harmonics (160-165) ===
    case P_SUB_HMAG0: if (sub) sub->Phmag[0] = v; break;
    case P_SUB_HMAG1: if (sub) sub->Phmag[1] = v; break;
    case P_SUB_HMAG2: if (sub) sub->Phmag[2] = v; break;
    case P_SUB_HMAG3: if (sub) sub->Phmag[3] = v; break;
    case P_SUB_HMAG4: if (sub) sub->Phmag[4] = v; break;
    case P_SUB_HMAG5: if (sub) sub->Phmag[5] = v; break;

    // === Apply parameters (for PADsynth wavetable rebuild) ===
    case P_APPLY_PARAMS:
        inst->master->applyparameters();
        if (part->kit[0].Ppadenabled) inst->padStale = false;
        break;
    }
}

// Inverse of envSeconds: seconds back to the editor's 0..127 time scale.
static inline float envKnob(float s) {
    if (s <= 0.0f) return 0.0f;
    const float v = 127.0f / 12.0f * log2f(1.0f + 100.0f * s);
    return v > 127.0f ? 127.0f : v;
}
static inline float bool127(bool b) { return b ? 127.0f : 0.0f; }

// Every case is the exact inverse of zasfx_set_param, so a knob read back after a preset import shows what the preset holds.
float zasfx_get_param(void* ptr, int index) {
    if (!ptr) return 0.0f;
    auto* inst = (ZasfxInstance*)ptr;
    Part* part = getPart(inst);
    ADnoteParameters* ad = getAD(inst);
    SUBnoteParameters* sub = getSUB(inst);
    PADnoteParameters* pad = getPAD(inst);
    FilterParams* flt = ad ? ad->GlobalPar.GlobalFilter : nullptr;
    EnvelopeParams* aenv = ad ? ad->GlobalPar.AmpEnvelope : nullptr;
    EnvelopeParams* fenv = ad ? ad->GlobalPar.FilterEnvelope : nullptr;
    EnvelopeParams* qenv = ad ? ad->GlobalPar.FreqEnvelope : nullptr;
    LFOParams* alfo = ad ? ad->GlobalPar.AmpLfo : nullptr;
    LFOParams* qlfo = ad ? ad->GlobalPar.FreqLfo : nullptr;
    LFOParams* flfo = ad ? ad->GlobalPar.FilterLfo : nullptr;
    auto voice = [&](int n) -> ADnoteVoiceParam* { return ad ? &ad->VoicePar[n] : nullptr; };
    auto oscil = [&](int n) -> OscilGen* { return ad ? ad->VoicePar[n].OscilGn : nullptr; };

    switch (index) {
    case P_MASTER_VOLUME: return inst->master->Volume * 127.0f;
    case P_MASTER_KEYSHIFT: return inst->master->Pkeyshift;
    case P_PART_VOLUME: return part->Volume * 127.0f;
    case P_PART_PANNING: return part->Ppanning;
    case P_PART_VELSCALE: return part->Pvelsns;
    case P_PART_VELSENSE: return part->Pveloffs;
    case P_POLYPHONY: return part->Ppolymode ? 1.0f : 0.0f;
    case P_PORTAMENTO_ENABLE: return bool127(part->ctl.portamento.portamento);
    case P_PORTAMENTO_TIME: return part->ctl.portamento.time;
    case P_PORTAMENTO_THRESH: return part->ctl.portamento.pitchthresh;

    case P_ADD_ENABLE: return part->kit[0].Padenabled ? 1.0f : 0.0f;
    case P_ADD_VOLUME: return ad ? volumeStep(ad->GlobalPar.Volume) : 0.0f;
    case P_ADD_PANNING: return ad ? ad->GlobalPar.PPanning : 64.0f;
    case P_ADD_DETUNE: return ad ? ad->GlobalPar.PDetune : 8192.0f;
    case P_ADD_COARSE_DETUNE: return ad ? ad->GlobalPar.PCoarseDetune : 0.0f;
    case P_ADD_BANDWIDTH: return ad ? ad->GlobalPar.PBandwidth : 64.0f;
    case P_ADD_STEREO: return ad ? bool127(ad->GlobalPar.PStereo) : 127.0f;
    case P_ADD_PUNCH_STRENGTH: return ad ? ad->GlobalPar.PPunchStrength : 0.0f;
    case P_ADD_PUNCH_TIME: return ad ? ad->GlobalPar.PPunchTime : 0.0f;
    case P_ADD_PUNCH_STRETCH: return ad ? ad->GlobalPar.PPunchStretch : 0.0f;

    case P_ADDV0_ENABLE: return voice(0) ? (voice(0)->Enabled ? 1.0f : 0.0f) : 0.0f;
    case P_ADDV0_VOLUME: return voiceStep(voice(0));
    case P_ADDV0_PANNING: return voice(0) ? voice(0)->PPanning : 64.0f;
    case P_ADDV0_DETUNE: return voice(0) ? voice(0)->PDetune : 8192.0f;
    case P_ADDV0_COARSE_DETUNE: return voice(0) ? voice(0)->PCoarseDetune : 0.0f;
    case P_ADDV0_OSCIL_SHAPE: return oscil(0) ? oscil(0)->Pcurrentbasefunc : 0.0f;
    case P_ADDV0_OSCIL_MAG0: return oscil(0) ? oscil(0)->Phmag[0] : 0.0f;
    case P_ADDV0_OSCIL_MAG1: return oscil(0) ? oscil(0)->Phmag[1] : 0.0f;
    case P_ADDV0_OSCIL_MAG2: return oscil(0) ? oscil(0)->Phmag[2] : 0.0f;
    case P_ADDV0_OSCIL_MAG3: return oscil(0) ? oscil(0)->Phmag[3] : 0.0f;
    case P_ADDV0_UNISON_SIZE: return voice(0) ? voice(0)->Unison_size : 1.0f;
    case P_ADDV0_UNISON_SPREAD: return voice(0) ? voice(0)->Unison_frequency_spread : 0.0f;
    case P_ADDV0_UNISON_VIBRATO: return voice(0) ? voice(0)->Unison_vibratto : 0.0f;
    case P_ADDV0_UNISON_VIBSPEED: return voice(0) ? voice(0)->Unison_vibratto_speed : 0.0f;
    case P_ADDV0_FM_TYPE: return voice(0) ? (float)(int)voice(0)->PFMEnabled : 0.0f;
    case P_ADDV0_FM_VOLUME: return voice(0) ? voice(0)->FMvolume * 127.0f : 0.0f;
    case P_ADDV0_FM_DAMP: return voice(0) ? voice(0)->PFMVolumeDamp : 0.0f;
    case P_ADDV0_NOISE_TYPE: return voice(0) ? voice(0)->Type : 0.0f;
    case P_ADDV0_FILTER_BYPASS: return voice(0) ? bool127(voice(0)->Pfilterbypass) : 0.0f;
    case P_ADDV0_DELAY: return voice(0) ? voice(0)->PDelay : 0.0f;

    case P_SUB_ENABLE: return part->kit[0].Psubenabled ? 1.0f : 0.0f;
    case P_SUB_VOLUME: return sub ? volumeStep(sub->Volume) : 0.0f;
    case P_SUB_PANNING: return sub ? sub->PPanning : 64.0f;
    case P_SUB_BANDWIDTH: return sub ? sub->Pbandwidth : 0.0f;
    case P_SUB_BWSCALE: return sub ? sub->Pbwscale : 64.0f;
    case P_SUB_DETUNE: return sub ? sub->PDetune : 8192.0f;
    case P_SUB_COARSE_DETUNE: return sub ? sub->PCoarseDetune : 0.0f;
    case P_SUB_NUM_STAGES: return sub ? sub->Pnumstages : 1.0f;
    case P_SUB_MAG_TYPE: return sub ? sub->Phmagtype : 0.0f;
    case P_SUB_START: return sub ? sub->Pstart : 0.0f;

    case P_PAD_ENABLE: return part->kit[0].Ppadenabled ? 1.0f : 0.0f;
    case P_PAD_VOLUME: return pad ? pad->PVolume : 0.0f;
    case P_PAD_PANNING: return pad ? pad->PPanning : 64.0f;
    case P_PAD_DETUNE: return pad ? pad->PDetune : 8192.0f;
    case P_PAD_COARSE_DETUNE: return pad ? pad->PCoarseDetune : 0.0f;
    case P_PAD_BANDWIDTH: return pad ? pad->Pbandwidth * 0.127f : 0.0f;
    case P_PAD_BW_SCALE: return pad ? pad->Pbwscale : 0.0f;
    case P_PAD_QUALITY: return pad ? pad->Pquality.samplesize : 0.0f;
    case P_PAD_STEREO: return pad ? bool127(pad->PStereo) : 127.0f;
    case P_PAD_MODE:
        if (!pad) return 0.0f;
        if (pad->Pmode == PADnoteParameters::pad_mode::bandwidth) return 0.0f;
        if (pad->Pmode == PADnoteParameters::pad_mode::discrete) return 1.0f;
        return 2.0f;

    case P_FILTER_TYPE: return flt ? flt->Ptype : 0.0f;
    case P_FILTER_SUBTYPE: return flt ? flt->Pcategory : 0.0f;
    case P_FILTER_CUTOFF: return flt ? 127.0f * logf(flt->basefreq / 20.0f) / logf(1000.0f) : 64.0f;
    // Inverse of FilterParams::baseqFromOldPq (upstream FilterParams.cpp, the Pq read-back law).
    case P_FILTER_RESONANCE: return flt ? roundf(127.0f * sqrtf(logf(0.9f + flt->baseq) / logf(1000.0f))) : 64.0f;
    case P_FILTER_STAGES: return flt ? flt->Pstages : 0.0f;
    case P_FILTER_GAIN: return flt ? flt->gain / 30.0f * 64.0f + 64.0f : 64.0f;
    case P_FILTER_TRACKING: return flt ? flt->freqtracking / 100.0f * 64.0f + 64.0f : 64.0f;
    case P_FILTER_CATEGORY: return flt ? flt->Pcategory : 0.0f;
    case P_FILTER_VELSCALE: return ad ? ad->GlobalPar.PFilterVelocityScale : 0.0f;
    case P_FILTER_VELFUNC: return ad ? ad->GlobalPar.PFilterVelocityScaleFunction : 64.0f;

    case P_AMPENV_ATTACK: return aenv ? envKnob(aenv->A_dt) : 0.0f;
    case P_AMPENV_DECAY: return aenv ? envKnob(aenv->D_dt) : 0.0f;
    case P_AMPENV_SUSTAIN: return aenv ? aenv->PS_val : 127.0f;
    case P_AMPENV_RELEASE: return aenv ? envKnob(aenv->R_dt) : 0.0f;
    case P_AMPENV_STRETCH: return aenv ? aenv->Penvstretch : 64.0f;
    case P_AMPENV_LINEARIZE: return aenv ? bool127(aenv->Plinearenvelope) : 0.0f;
    case P_AMPENV_FORCED_RELEASE: return aenv ? bool127(aenv->Pforcedrelease) : 127.0f;
    case P_AMPENV_REPEATING: return aenv ? bool127(aenv->Prepeating) : 0.0f;
    case P_AMPENV_A_VALUE: return aenv ? aenv->PA_val : 0.0f;
    case P_AMPENV_D_VALUE: return aenv ? aenv->PD_val : 0.0f;

    case P_FILTENV_ATTACK: return fenv ? envKnob(fenv->A_dt) : 0.0f;
    case P_FILTENV_DECAY: return fenv ? envKnob(fenv->D_dt) : 0.0f;
    case P_FILTENV_SUSTAIN: return inst->filtEnvSustain;
    case P_FILTENV_RELEASE: return fenv ? envKnob(fenv->R_dt) : 0.0f;
    case P_FILTENV_DEPTH: {
        if (!fenv) return 0.0f;
        const float d = ((float)fenv->PD_val - 64.0f) / 63.0f * 127.0f;
        return d < 0.0f ? 0.0f : d;
    }
    case P_FILTENV_A_VALUE: return fenv ? fenv->PA_val : 64.0f;
    case P_FILTENV_D_VALUE: return fenv ? fenv->PD_val : 64.0f;
    case P_FILTENV_R_VALUE: return fenv ? fenv->PR_val : 64.0f;
    case P_FILTENV_STRETCH: return fenv ? fenv->Penvstretch : 0.0f;
    case P_FILTENV_FORCED_RELEASE: return fenv ? bool127(fenv->Pforcedrelease) : 127.0f;

    case P_FREQENV_ATTACK: return qenv ? envKnob(qenv->A_dt) : 0.0f;
    case P_FREQENV_RELEASE: return qenv ? envKnob(qenv->R_dt) : 0.0f;
    case P_FREQENV_DEPTH: return qenv ? qenv->PA_val : 64.0f;
    case P_FREQENV_A_VALUE: return qenv ? qenv->PA_val : 64.0f;
    case P_FREQENV_R_VALUE: return qenv ? qenv->PR_val : 64.0f;
    case P_FREQENV_STRETCH: return qenv ? qenv->Penvstretch : 0.0f;
    case P_FREQENV_FORCED_RELEASE: return qenv ? bool127(qenv->Pforcedrelease) : 127.0f;

    case P_LFO_AMP_FREQ: return alfo ? alfo->freq : 0.0f;
    case P_LFO_AMP_DEPTH: return alfo ? alfo->Pintensity : 0.0f;
    case P_LFO_AMP_DELAY: return alfo ? alfo->delay : 0.0f;
    case P_LFO_AMP_TYPE: return alfo ? alfo->PLFOtype : 0.0f;
    case P_LFO_FREQ_FREQ: return qlfo ? qlfo->freq : 0.0f;
    case P_LFO_FREQ_DEPTH: return qlfo ? qlfo->Pintensity : 0.0f;
    case P_LFO_FREQ_DELAY: return qlfo ? qlfo->delay : 0.0f;
    case P_LFO_FREQ_TYPE: return qlfo ? qlfo->PLFOtype : 0.0f;
    case P_LFO_FILT_FREQ: return flfo ? flfo->freq : 0.0f;
    case P_LFO_FILT_DEPTH: return flfo ? flfo->Pintensity : 0.0f;

    case P_EFX1_TYPE: return part->partefx[0] ? part->partefx[0]->geteffect() : 0.0f;
    case P_EFX1_PRESET: return part->partefx[0] ? part->partefx[0]->getpreset() : 0.0f;
    case P_EFX2_TYPE: return part->partefx[1] ? part->partefx[1]->geteffect() : 0.0f;
    case P_EFX2_PRESET: return part->partefx[1] ? part->partefx[1]->getpreset() : 0.0f;
    case P_EFX3_TYPE: return part->partefx[2] ? part->partefx[2]->geteffect() : 0.0f;
    case P_EFX3_PRESET: return part->partefx[2] ? part->partefx[2]->getpreset() : 0.0f;
    // setPsysefxvol(Ppart, Pefx, v) stores Psysefxvol[Pefx][Ppart].
    case P_REVERB_MIX: return inst->master->Psysefxvol[0][0];
    case P_REVERB_PRESET: return (float)inst->reverbPreset;
    case P_ECHO_MIX: return inst->master->Psysefxvol[1][0];

    case P_ADDV1_ENABLE: return voice(1) ? (voice(1)->Enabled ? 1.0f : 0.0f) : 0.0f;
    case P_ADDV1_VOLUME: return voiceStep(voice(1));
    case P_ADDV1_DETUNE: return voice(1) ? voice(1)->PDetune : 8192.0f;
    case P_ADDV1_COARSE_DETUNE: return voice(1) ? voice(1)->PCoarseDetune : 0.0f;
    case P_ADDV1_OSCIL_SHAPE: return oscil(1) ? oscil(1)->Pcurrentbasefunc : 0.0f;
    case P_ADDV2_ENABLE: return voice(2) ? (voice(2)->Enabled ? 1.0f : 0.0f) : 0.0f;
    case P_ADDV2_VOLUME: return voiceStep(voice(2));
    case P_ADDV2_DETUNE: return voice(2) ? voice(2)->PDetune : 8192.0f;
    case P_ADDV2_COARSE_DETUNE: return voice(2) ? voice(2)->PCoarseDetune : 0.0f;
    case P_ADDV2_OSCIL_SHAPE: return oscil(2) ? oscil(2)->Pcurrentbasefunc : 0.0f;
    case P_ADDV3_ENABLE: return voice(3) ? (voice(3)->Enabled ? 1.0f : 0.0f) : 0.0f;
    case P_ADDV3_VOLUME: return voiceStep(voice(3));
    case P_ADDV3_DETUNE: return voice(3) ? voice(3)->PDetune : 8192.0f;
    case P_ADDV3_COARSE_DETUNE: return voice(3) ? voice(3)->PCoarseDetune : 0.0f;
    case P_ADDV3_OSCIL_SHAPE: return oscil(3) ? oscil(3)->Pcurrentbasefunc : 0.0f;

    case P_SUB_HMAG0: return sub ? sub->Phmag[0] : 0.0f;
    case P_SUB_HMAG1: return sub ? sub->Phmag[1] : 0.0f;
    case P_SUB_HMAG2: return sub ? sub->Phmag[2] : 0.0f;
    case P_SUB_HMAG3: return sub ? sub->Phmag[3] : 0.0f;
    case P_SUB_HMAG4: return sub ? sub->Phmag[4] : 0.0f;
    case P_SUB_HMAG5: return sub ? sub->Phmag[5] : 0.0f;
    default: return 0.0f;
    }
}

// Load a complete instrument preset from XML string.
// Returns 0 on success, negative on error.
int zasfx_load_preset_xml(void* ptr, const char* xml_data, int len) {
    if (!ptr || !xml_data || len <= 0) return -1;

    auto* inst = (ZasfxInstance*)ptr;
    Part* part = getPart(inst);

    // Stop all notes before changing instrument
    part->AllNotesOff();
    part->defaultsinstrument();

    // Parse XML
    XMLwrapper xml;
    std::string xmlStr(xml_data, len);
    if (!xml.putXMLdata(xmlStr.c_str())) {
        return -2;
    }

    // Navigate to INSTRUMENT branch and load
    if (xml.enterbranch("INSTRUMENT") == 0) {
        return -3;
    }

    part->getfromXMLinstrument(xml);
    xml.exitbranch();

    // The SUS knob has no field of its own: read it back from a free-mode filter envelope (the shape syncFilterEnvelope writes),
    // so a later knob edit that re-syncs the envelope keeps the preset's sustain instead of dropping it to the centre.
    inst->filtEnvSustain = 0.0f;
    ADnoteParameters* ad = getAD(inst);
    EnvelopeParams* fenv = ad ? ad->GlobalPar.FilterEnvelope : nullptr;
    if (fenv && fenv->Pfreemode && fenv->Penvpoints == 4 && fenv->Penvsustain == 2) {
        const float peak = (float)fenv->Penvval[1] - 64.0f;
        if (peak > 0.5f) {
            const float sus = ((float)fenv->Penvval[2] - 64.0f) / peak * 127.0f;
            inst->filtEnvSustain = sus < 0.0f ? 0.0f : sus > 127.0f ? 127.0f : sus;
        }
    }

    // Apply non-realtime parameters (PADsynth wavetable generation etc.)
    part->applyparameters();
    inst->padStale = !part->kit[0].Ppadenabled;

    return 0;
}

} // extern "C"
