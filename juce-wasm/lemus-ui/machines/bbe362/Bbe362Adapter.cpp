/*
 * Bbe362Adapter.cpp — upstream's BBE 362 panel (machines/bbe362/plugin/HardwareView.cpp) behind LemusMachine.h.
 *
 * createLayout() is upstream's machines/bbe362/plugin/PluginProcessor.cpp lines 6-33 (commit in
 * lemus-wasm/upstream/COMMIT) with the power switch fixed on.
 */
#include "HardwareView.h"
#include "PanelData.h"

juce::AudioProcessorValueTreeState::ParameterLayout Bbe362Processor::createLayout()
{
	using namespace juce;
	auto number = [](const String &t) { return t.retainCharacters("-+.0123456789").getFloatValue(); };
	// LO CONTOUR and PROCESS read in their nine dots, MIN the first and MAX the ninth, to two places.
	auto knob = [number](const String &id, const String &name) {
		return std::make_unique<AudioParameterFloat>(ParameterID{id, 1}, name, NormalisableRange<float>(1.0f, 9.0f, 0.01f), 5.0f,
		                                             AudioParameterFloatAttributes()
		                                                 .withStringFromValueFunction([](float v, int) { return String(v, 2); })
		                                                 .withValueFromStringFunction(number));
	};
	std::vector<std::unique_ptr<RangedAudioParameter>> p;
	p.push_back(knob("lo", "Lo Contour"));
	p.push_back(knob("process", "Process"));
	p.push_back(std::make_unique<AudioParameterBool>(
		ParameterID{"function", 1}, "Function", true,
		AudioParameterBoolAttributes()
			.withStringFromValueFunction([](bool v, int) { return v ? String("In") : String("Out"); })
			.withValueFromStringFunction([](const String &t) { return t.trim().equalsIgnoreCase("in") || t.getIntValue() == 1; })));
	p.push_back(std::make_unique<LemusFixedOn>("power", "Power"));
	p.push_back(std::make_unique<AudioParameterFloat>(
		ParameterID{"input", 1}, "Input", NormalisableRange<float>(-12.0f, 24.0f, 0.1f), 0.0f,
		AudioParameterFloatAttributes()
			.withLabel("dB")
			.withStringFromValueFunction([](float v, int) { return (v > 0 ? "+" : "") + String(v, 1) + " dB"; })
			.withValueFromStringFunction(number)));
	return {p.begin(), p.end()};
}

namespace {

struct Bbe362 : LemusMachine
{
    using View = bbe362::HardwareView;
    Bbe362Processor processor;
    View panel{processor};

    Bbe362() { panel.setSize(View::kWidth, View::kHeight); } // upstream: its editor does this

    juce::Component& view() override { return panel; }
    int valueCount() const override { return processor.getParameters().size(); }
    float value(int index) const override { return processor.parameterValue(index); }
    void setValue(int index, float value) override { processor.setParameterValue(index, value); }
    void setLamps(int bits) override { processor.setLamps(bits); }
    void idle() override { panel.timerCallbackForTests(); }

    juce::Point<float> place(const juce::String& part) const override
    {
        const auto mm = [](float x, float y) { return juce::Point<float>(x, y) * View::kPxPerMm; };
        if (part == "lo") return mm(bbe362panel::kLo.x, bbe362panel::kLo.y);
        if (part == "process") return mm(bbe362panel::kProcess.x, bbe362panel::kProcess.y);
        if (part == "function") return mm(bbe362panel::kFunction.x, bbe362panel::kFunction.y);
        if (part == "power") return mm(bbe362panel::kRocker.cx(), bbe362panel::kRocker.cy());
        if (part == "input") return lemusBarInput(View::kWidth, View::kPanelHeight, View::kBarHeight);
        return {-1, -1};
    }
    int unmappedControls() const override { return lemusUnmapped(*this, processor); }
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Bbe362>(); }
