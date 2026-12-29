/*
 * PluginProcessor.h — stands in for upstream's machines/bbe362/plugin/PluginProcessor.h, which HardwareView.h
 * includes by this name. Same class name and the members the view calls; no circuit, no sound, no files.
 */
#pragma once

#include "LemusMachine.h"
#include "host/Artwork.h"

class Bbe362Processor : public LemusStandInProcessor
{
public:
    Bbe362Processor() : m_params(*this, nullptr, "BBE362", createLayout()) { listenToParameters(); }

    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    bool powered() const { return true; }                       // LemusFixedOn
    bool functionIn() const { return parameterValue(2) > 0.5f; }
    // The worklet's bits (src/engine/lemus/lemusEffects.ts, bbe362Lamps)
    float clipLed(int channel) const { return float((m_lamps >> (4 * (channel & 1))) & 15) / 15.0f; }
    bool lampsLit() const { return (m_lamps & 0x300) != 0; }
    void setLamps(int bits) { m_lamps = bits; }

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout createLayout();

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    int m_lamps = 0;
};
