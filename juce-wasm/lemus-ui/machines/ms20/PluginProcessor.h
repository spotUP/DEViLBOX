/*
 * PluginProcessor.h — stands in for upstream's machines/ms20/plugin/PluginProcessor.h, which HardwareView.cpp
 * includes by this name. Same class name and the members the view calls; no circuit, no sound, no files.
 */
#pragma once

#include "LemusMachine.h"
#include "ms20/core/machine.h"
#include "host/Artwork.h"
#include "host/StandaloneInput.h"

class Ms20Processor : public LemusStandInProcessor, public lemus::StandaloneInputUser
{
public:
    static constexpr int kParams = 36;            // upstream's parameters; the values after them are below
    static constexpr float kPowerOffBelow = 0.5f; // upstream: VOLUME's counter-clockwise click
    // lemusMachines.ts, MS20_PARAMS
    enum Value { vWheel = kParams, vMomentary, vFilterRev, vFirstInput, vCount = vFirstInput + ms20::kFirstOutput };

    struct Display
    {
        std::array<bool, ms20::Machine::kKeys> keys{};
        ms20::Machine::Leds leds;
        ms20::SolverStats solver;
    };

    Ms20Processor();

    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks

    void setKey(int key, bool down);
    void setWheel(double wheel);
    void setMomentary(bool down);
    ms20::Manual manual() const { return m_manual; }
    ms20::Patch patch() const { return m_patch; }
    void setPatch(const ms20::Patch& patch);
    bool rev2() const { return m_rev2; }
    void setRev2(bool on);
    bool inputOn() const { return false; }    // the synth has no audio input in this app
    bool inputHeard() const { return false; }
    bool powered() const { return parameterValue(kVolume) >= kPowerOffBelow; }
    Display display() const;

    float value(int index) const;
    void setFromPage(int index, float value);
    void setLamps(int bits) { m_lamps = bits; }

private:
    static constexpr int kVolume = 30;
    static constexpr int kLowestNote = 48; // upstream keyForNote(): C3 to C6 are the 37 keys
    static juce::AudioProcessorValueTreeState::ParameterLayout layout();

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    ms20::Manual m_manual{};
    ms20::Patch m_patch;
    bool m_rev2 = false;
    int m_lamps = 0;
    std::array<bool, ms20::Machine::kKeys> m_pressed{};
};
