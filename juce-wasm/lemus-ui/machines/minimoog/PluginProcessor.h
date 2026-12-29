/*
 * PluginProcessor.h — stands in for upstream's machines/minimoog/plugin/PluginProcessor.h, which HardwareView.cpp
 * includes by this name. Same class name and the members the view calls; no circuit, no sound, no files.
 */
#pragma once

#include "LemusMachine.h"
#include "minimoog/core/board.h"
#include "host/Artwork.h"
#include "host/StandaloneInput.h"

class MinimoogProcessor : public LemusStandInProcessor, public lemus::StandaloneInputUser
{
public:
    static constexpr int kParams = 44; // upstream's parameters; the values after them are below
    // src/packages/lemus-minimoog/machine.ts
    enum Value { vPitchWheel = kParams, vModWheel, vCount };

    struct Snapshot
    {
        std::array<bool, minimoog::kKeys> keys{};
        double pitchWheel = 0.5, modWheel = 0;
        bool overload = false;
        float peak = 0;
    };

    // Upstream's parameter IDs
    struct Id
    {
        static constexpr const char *tune = "tune", *glide = "glide", *modMix = "modMix", *oscMod = "oscMod",
                                    *osc3Control = "osc3Control";
        static constexpr const char *range1 = "range1", *range2 = "range2", *range3 = "range3";
        static constexpr const char *wave1 = "wave1", *wave2 = "wave2", *wave3 = "wave3";
        static constexpr const char *freq2 = "freq2", *freq3 = "freq3";
        static constexpr const char *vol1 = "vol1", *vol2 = "vol2", *vol3 = "vol3", *volExt = "volExt",
                                    *volNoise = "volNoise";
        static constexpr const char *on1 = "on1", *on2 = "on2", *on3 = "on3", *onExt = "onExt", *onNoise = "onNoise",
                                    *noise = "noise";
        static constexpr const char *filterMod = "filterMod", *kbd1 = "kbd1", *kbd2 = "kbd2";
        static constexpr const char *cutoff = "cutoff", *emphasis = "emphasis", *amount = "amount";
        static constexpr const char *fAttack = "fAttack", *fDecay = "fDecay", *fSustain = "fSustain";
        static constexpr const char *lAttack = "lAttack", *lDecay = "lDecay", *lSustain = "lSustain";
        static constexpr const char *volume = "volume", *mainOut = "mainOut", *a440 = "a440", *phones = "phones",
                                    *power = "power", *phonesToExt = "phonesToExt";
        static constexpr const char *decay = "decay", *glideOn = "glideOn";
    };

    MinimoogProcessor();

    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks

    void setKey(int key, bool down);
    void setPitchWheel(double w); // 0..1; below 0 the wheel goes back to where it rests
    void setModWheel(double w);
    bool sideChainIn() const { return false; } // the synth has no audio input in this app
    Snapshot snapshot() const { return m_snapshot; }

    float value(int index) const;
    void setFromPage(int index, float value);
    void setLamps(int bits) { m_snapshot.overload = (bits & 1) != 0; }

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout layout();
    void parameterMoved(int index) override { lemusValueChanged(index, value(index)); }

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    Snapshot m_snapshot;
};
