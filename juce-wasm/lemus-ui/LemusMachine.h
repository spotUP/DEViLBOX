/*
 * LemusMachine.h — what the bridge needs from one lemus machine. Each machine has one adapter file under
 * machines/<name>/ that builds upstream's own panel view and implements this.
 *
 * Values are the ones of src/engine/lemus/lemusMachines.ts: same index, same units.
 */
#pragma once

#include <juce_audio_processors/juce_audio_processors.h>

#include "host/PanelFrame.h"

struct LemusMachine
{
    virtual ~LemusMachine() = default;
    virtual juce::Component& view() = 0;
    virtual int valueCount() const = 0;
    virtual float value(int index) const = 0;
    virtual void setValue(int index, float value) = 0; // from the page; never reported back
    virtual void setLamps(int bits) = 0;               // the worklet's `lamps` message
    virtual void setLevel(int, float) {}               // the worklet's `levels` message, one lamp of a meter; or a reading of the page
    virtual void setRom(bool) {}                       // the machine's CPU program is there
    virtual void idle() = 0;                           // once a frame: what upstream's view does in its timer
    virtual juce::Point<float> place(const juce::String& part) const = 0; // for the checks, in view pixels
    virtual int unmappedControls() const = 0;
};

std::unique_ptr<LemusMachine> createLemusMachine(); // the adapter

// In the bridge: what the panel did.
void lemusValueChanged(int index, float value);
void lemusNoteChanged(int midi, bool down);

// An effect's own power or bypass switch: the effect list has the switch, so the machine's stays on whatever is clicked.
struct LemusFixedOn : juce::AudioParameterBool
{
    LemusFixedOn(const char* id, const char* name) : AudioParameterBool(juce::ParameterID{id, 1}, name, true) {}
private:
    void setValue(float) override {}
};

// The parts of an AudioProcessor that mean nothing here: the sound is made by our worklet engine.
class LemusStandInProcessor : public juce::AudioProcessor, private juce::AudioProcessorParameter::Listener
{
public:
    LemusStandInProcessor()
        : AudioProcessor(BusesProperties().withOutput("Output", juce::AudioChannelSet::stereo(), true)) {}

    void prepareToPlay(double, int) override {}
    void releaseResources() override {}
    void processBlock(juce::AudioBuffer<float>&, juce::MidiBuffer&) override {}
    juce::AudioProcessorEditor* createEditor() override { return nullptr; }
    bool hasEditor() const override { return false; }
    const juce::String getName() const override { return "lemus"; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    double getTailLengthSeconds() const override { return 0; }
    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram(int) override {}
    const juce::String getProgramName(int) override { return {}; }
    void changeProgramName(int, const juce::String&) override {}
    void getStateInformation(juce::MemoryBlock&) override {}
    void setStateInformation(const void*, int) override {}

    float parameterValue(int index) const
    {
        const auto* p = parameter(index);
        return p->convertFrom0to1(p->getValue());
    }

    // A control the mouse holds keeps its place: the page's value for it is older than the hand.
    void setParameterValue(int index, float value)
    {
        if (m_held[size_t(index)]) return;
        auto* p = parameter(index);
        const float v = p->convertTo0to1(value);
        if (v == p->getValue()) return;
        const juce::ScopedValueSetter<bool> quiet(m_fromPage, true);
        p->setValueNotifyingHost(v);
    }

protected:
    // The panel moved parameter `index`. A machine whose table has another order or other units than the plugin's
    // parameters reports it its own way.
    virtual void parameterMoved(int index) { lemusValueChanged(index, parameterValue(index)); }

    void listenToParameters()
    {
        m_held.assign(size_t(getParameters().size()), false);
        for (auto* p : getParameters()) p->addListener(this);
    }

private:
    juce::RangedAudioParameter* parameter(int index) const
    {
        return static_cast<juce::RangedAudioParameter*>(getParameters()[index]);
    }
    void parameterValueChanged(int index, float) override
    {
        if (!m_fromPage) parameterMoved(index);
    }
    void parameterGestureChanged(int index, bool starting) override { m_held[size_t(index)] = starting; }

    std::vector<bool> m_held;
    bool m_fromPage = false;
};

// For the effects' adapters. The INPUT slider of upstream's bar below the panel: the middle of its track.
inline juce::Point<float> lemusBarInput(int width, int panelHeight, int barHeight)
{
    lemus::panel::Bar bar{width, panelHeight, barHeight};
    return lemus::panel::barSliderTrack(bar[bar.add(lemus::panel::Bar::kSlider, "")], 52.0f).getCentre(); // kInputLabelWidth
}

// How many of the plugin's parameters have no place on the panel.
inline int lemusUnmapped(const LemusMachine& machine, const juce::AudioProcessor& processor)
{
    int n = 0;
    for (auto* p : processor.getParameters())
        n += machine.place(static_cast<juce::RangedAudioParameter*>(p)->getParameterID()).x < 0;
    return n;
}
