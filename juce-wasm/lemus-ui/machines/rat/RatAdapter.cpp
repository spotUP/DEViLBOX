/*
 * RatAdapter.cpp — upstream's RAT panel (machines/rat/plugin/HardwareView.cpp) behind LemusMachine.h.
 *
 * createLayout() is upstream's machines/rat/plugin/PluginProcessor.cpp lines 6-28 (commit in
 * lemus-wasm/upstream/COMMIT) with the footswitch, a true bypass, fixed on.
 */
#include "HardwareView.h"
#include "PanelData.h"

juce::AudioProcessorValueTreeState::ParameterLayout RatProcessor::createLayout()
{
	using namespace juce;
	auto number = [](const String &t) { return t.retainCharacters("-+.0123456789").getFloatValue(); };
	auto knob = [number](const String &id, const String &name, float def) {
		return std::make_unique<AudioParameterFloat>(ParameterID{id, 1}, name, NormalisableRange<float>(0.0f, 10.0f, 0.01f), def,
		                                             AudioParameterFloatAttributes()
		                                                 .withStringFromValueFunction([](float v, int) { return String(v, 2); })
		                                                 .withValueFromStringFunction(number));
	};
	std::vector<std::unique_ptr<RangedAudioParameter>> p;
	p.push_back(knob("distortion", "Distortion", 5.0f));
	p.push_back(knob("filter", "Filter", 4.0f));
	p.push_back(knob("volume", "Volume", 5.0f));
	p.push_back(std::make_unique<LemusFixedOn>("on", "On"));
	p.push_back(std::make_unique<AudioParameterFloat>(
		ParameterID{"input", 1}, "Input", NormalisableRange<float>(-12.0f, 24.0f, 0.1f), 0.0f,
		AudioParameterFloatAttributes()
			.withLabel("dB")
			.withStringFromValueFunction([](float v, int) { return (v > 0 ? "+" : "") + String(v, 1) + " dB"; })
			.withValueFromStringFunction(number)));
	return {p.begin(), p.end()};
}

namespace {

struct Rat : LemusMachine
{
    using View = rat::HardwareView;
    RatProcessor processor;
    View panel{processor};
    std::array<float, 5> shown{};

    Rat() { panel.setSize(View::kWidth, View::kHeight); } // upstream: its editor does this

    juce::Component& view() override { return panel; }
    int valueCount() const override { return processor.getParameters().size(); }
    float value(int index) const override { return processor.parameterValue(index); }
    void setValue(int index, float value) override { processor.setParameterValue(index, value); }
    void setLamps(int) override {} // the pedal has none
    void idle() override // upstream's timerCallback(), which is private in this view
    {
        std::array<float, 5> now{};
        for (size_t i = 0; i < now.size(); ++i) now[i] = processor.parameterValue(int(i));
        if (now == shown) return;
        shown = now;
        panel.repaint();
    }

    juce::Point<float> place(const juce::String& part) const override
    {
        // HardwareView.cpp's kOriginX and kOriginY
        const auto mm = [](float x, float y) {
            return juce::Point<float>(x + (float(View::kWidth) / View::kPxPerMm - ratpanel::kWidth) / 2, y + 9.0f) * View::kPxPerMm;
        };
        const char* const knobs[3] = {"distortion", "filter", "volume"};
        for (int k = 0; k < 3; ++k)
            if (part == knobs[k]) return mm(ratpanel::kScales[k].cx, ratpanel::kScales[k].cy);
        if (part == "on") return mm(ratpanel::kFootswitch.x, ratpanel::kFootswitch.y);
        if (part == "input") return lemusBarInput(View::kWidth, View::kPanelHeight, View::kBarHeight);
        return {-1, -1};
    }
    int unmappedControls() const override { return lemusUnmapped(*this, processor); }
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Rat>(); }
