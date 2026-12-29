/*
 * PluginProcessor.h — stands in for upstream's machines/rat/plugin/PluginProcessor.h, which HardwareView.h
 * includes by this name. Same class name and the members the view calls; no circuit, no sound, no files.
 */
#pragma once

#include "LemusMachine.h"
#include "host/Artwork.h"

class RatProcessor : public LemusStandInProcessor
{
public:
    RatProcessor() : m_params(*this, nullptr, "RAT", createLayout()) { listenToParameters(); }

    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    bool engaged() const { return true; }                       // LemusFixedOn

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout createLayout();

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
};
