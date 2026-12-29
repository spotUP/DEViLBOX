/*
 * PluginProcessor.h — stands in for upstream's machines/proone/plugin/PluginProcessor.h, which HardwareView.cpp
 * includes by this name. Same class name and the members the view calls; no circuit, no sound, no files.
 */
#pragma once

#include "LemusMachine.h"
#include "proone/core/machine.h"
#include "host/Artwork.h"
#include "host/StandaloneInput.h"

class ProOneProcessor : public LemusStandInProcessor, public lemus::StandaloneInputUser
{
public:
    static constexpr int kParams = 54; // upstream's parameters; the values after them are below
    // lemusMachines.ts, PROONE_PARAMS
    enum Value { vPitchWheel = kParams, vModWheel, vPower, vCount };

    struct Display
    {
        std::array<bool, proone::Board::kKeys> keys{};
        bool gate = false;
    };

    ProOneProcessor();

    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks

    void setKey(int key, bool down);
    void setWheels(double pitch, double mod);
    proone::Wheels wheels() const { return m_wheels; }
    bool powered() const { return m_powered; }
    void setPowered(bool on);
    bool audioInPlugged() const { return false; } // the synth has no audio input in this app
    bool asleep() const { return false; }
    Display display() const;

    float value(int index) const;
    void setFromPage(int index, float value);
    void setLamps(int bits) { m_lamps = bits; }

private:
    static constexpr int kLowestNote = 36; // upstream keyForNote(): C2 to C5 are the 37 keys
    static juce::AudioProcessorValueTreeState::ParameterLayout layout();

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    proone::Wheels m_wheels;
    bool m_powered = true;
    int m_lamps = 0;
    std::array<bool, proone::Board::kKeys> m_pressed{};
};
