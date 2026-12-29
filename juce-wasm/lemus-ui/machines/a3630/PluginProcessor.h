/*
 * PluginProcessor.h — stands in for upstream's machines/a3630/plugin/PluginProcessor.h, which HardwareView.h
 * includes by this name. Same class name and the members the view calls; no circuit, no sound, no files.
 */
#pragma once

#include "LemusMachine.h"
#include "host/Artwork.h"

#include <array>
#include <atomic>

class A3630Processor : public LemusStandInProcessor
{
public:
    static constexpr const char* kKnobs[7] = {"threshold", "ratio", "attack", "release", "output", "gate", "rate"};
    static constexpr const char* kSwitches[4] = {"peak", "knee", "meter", "bypass"};
    static juce::String id(int channel, const char* name) { return juce::String(channel == 0 ? "a_" : "b_") + name; }

    A3630Processor() : m_params(*this, nullptr, "A3630", createLayout()) { listenToParameters(); }

    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    bool powered() const { return true; }                       // LemusFixedOn
    bool linked() const { return parameterValue(kLink) > 0.5f; }
    bool sideChainOn() const { return true; } // only a tooltip: the effect has a side chain input here

    struct Lamps
    {
        std::array<std::atomic<float>, 12> gr{}, io{};
        std::atomic<float> open{0}, close{0};
    };
    const Lamps& lamps(int channel) const { return m_lamps[size_t(channel & 1)]; }
    // The worklet's `levels`: per channel 12 of gain reduction, 12 of level, the gate's open and close lamps.
    void setLevel(int index, float level)
    {
        if (index < 0 || index >= 52) return;
        auto& l = m_lamps[size_t(index / 26)];
        const auto k = size_t(index % 26);
        (k < 12 ? l.gr[k] : k < 24 ? l.io[k - 12] : k == 24 ? l.open : l.close) = level;
    }

private:
    static constexpr int kLink = 26; // after both channels' 13
    static juce::AudioProcessorValueTreeState::ParameterLayout createLayout();

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    std::array<Lamps, 2> m_lamps;
};
