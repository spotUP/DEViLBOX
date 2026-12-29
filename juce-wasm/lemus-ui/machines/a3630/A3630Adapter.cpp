/*
 * A3630Adapter.cpp — upstream's Alesis 3630 panel (machines/a3630/plugin/HardwareView.cpp) behind LemusMachine.h.
 *
 * The tables and createLayout() are upstream's machines/a3630/plugin/PluginProcessor.cpp lines 7-46 (commit in
 * lemus-wasm/upstream/COMMIT) with the power switch fixed on.
 */
#include "HardwareView.h"
#include "Scales.h"

#include <A3630Panel.h>

namespace {
// A switch's two positions, out first; the second is the switch pressed in.
struct SwitchSpec {
	const char *name, *label, *out, *in;
};
constexpr SwitchSpec kSwitchSpecs[4] = {{"peak", "Peak/RMS", "RMS", "Peak"},
                                        {"knee", "Hard/Soft Knee", "Soft Knee", "Hard Knee"},
                                        {"meter", "Input/Output", "Output", "Input"},
                                        {"bypass", "Bypass/Comp", "Comp", "Bypass"}};
constexpr const char *kKnobNames[7] = {"Threshold", "Ratio", "Attack", "Release", "Output", "Gate Threshold", "Gate Rate"};
constexpr float kKnobDefaults[7] = {1.0f, 0.5f, 0.5f, 0.5f, 0.5f, 0.0f, 0.5f};
} // namespace

juce::AudioProcessorValueTreeState::ParameterLayout A3630Processor::createLayout()
{
	using namespace juce;
	std::vector<std::unique_ptr<RangedAudioParameter>> p;
	for (int ch = 0; ch < 2; ++ch) {
		const String side = ch == 0 ? "A " : "B ";
		for (int k = 0; k < 7; ++k) {
			const auto &scale = a3630::scaleFor(kKnobs[k]);
			p.push_back(std::make_unique<AudioParameterFloat>(
				ParameterID{id(ch, kKnobs[k]), 1}, side + kKnobNames[k], NormalisableRange<float>(0.0f, 1.0f, 0.001f), kKnobDefaults[k],
				AudioParameterFloatAttributes()
					.withStringFromValueFunction([&scale](float v, int) { return scale.text(v); })
					.withValueFromStringFunction([&scale](const String &t) { return scale.positionFromText(t); })));
		}
		for (const auto &s : kSwitchSpecs)
			p.push_back(std::make_unique<AudioParameterChoice>(ParameterID{id(ch, s.name), 1}, side + s.label, StringArray{s.out, s.in}, 0));
		p.push_back(std::make_unique<AudioParameterChoice>(ParameterID{id(ch, "level"), 1}, side + "In/Out Level (rear)",
		                                                    StringArray{"+4 dBu", "-10 dBV"}, 0));
		p.push_back(std::make_unique<AudioParameterChoice>(ParameterID{id(ch, "sidechain"), 1}, side + "Side Chain (rear)",
		                                                    StringArray{"No Plug", "Plug In"}, 0));
	}
	p.push_back(std::make_unique<AudioParameterChoice>(ParameterID{"link", 1}, "Stereo Link", StringArray{"Dual Mono", "Stereo Link"}, 0));
	p.push_back(std::make_unique<LemusFixedOn>("power", "Power"));
	return {p.begin(), p.end()};
}

namespace {

struct A3630 : LemusMachine
{
    using View = a3630::HardwareView;
    A3630Processor processor;
    View panel{processor};
    const juce::var data = juce::JSON::parse(juce::String::fromUTF8(A3630Panel::panel_json, A3630Panel::panel_jsonSize));

    A3630() { panel.setSize(View::kWidth, View::kHeight); } // upstream: its editor does this

    juce::Component& view() override { return panel; }
    int valueCount() const override { return processor.getParameters().size(); }
    float value(int index) const override { return processor.parameterValue(index); }
    void setValue(int index, float value) override { processor.setParameterValue(index, value); }
    void setLamps(int) override {} // its lamps are levels
    void setLevel(int index, float level) override { processor.setLevel(index, level); }
    void idle() override { panel.timerCallbackForTests(); }

    // "a_level" and "a_sidechain" are places of the rear view, which a click on "rear" shows and hides.
    juce::Point<float> place(const juce::String& part) const override
    {
        const auto num = [](const juce::var& v) { return float(double(v)); };
        const auto mm = [](float x, float y) { return juce::Point<float>(x, y) * View::kPxPerMm; };
        if (part == "rear")
        {
            lemus::panel::Bar bar{View::kWidth, View::kPanelHeight, View::kBarHeight};
            return bar[bar.add(lemus::panel::Bar::kRear, "")].getCentre();
        }
        if (part == "link") return mm(num(data["link"]["x"]), num(data["link"]["y"]));
        if (part == "power")
        {
            const auto& r = data["power"]["rocker"];
            return mm(num(r[0]) + num(r[2]) / 2, num(r[1]) + num(r[3]) / 2);
        }
        const int channel = part.startsWith("a_") ? 0 : part.startsWith("b_") ? 1 : -1;
        const auto name = part.substring(2);
        const float dx = channel == 1 ? num(data["channel_b"]) : 0.0f;
        if (channel < 0) return {-1, -1};
        for (const auto& k : *data["knobs"].getArray())
            if (k["name"].toString() == name) return mm(num(k["x"]) + dx, num(data["knob"]["y"]));
        for (const auto& s : *data["switches"].getArray())
            if (s["name"].toString() == name) return mm(num(s["x"]) + dx, num(s["y"]));
        const auto& rear = data["rear"];
        const float left = num(rear["chassis"][0]);
        if (name == "level")
            for (const auto& s : *rear["switches"].getArray())
                if (int(s["channel"]) == channel) return mm(left + num(s["x"]), num(rear["switch_y"]));
        if (name == "sidechain")
            for (const auto& j : *rear["jacks"].getArray())
                if (j["kind"].toString() == "sidechain" && int(j["channel"]) == channel) return mm(left + num(j["x"]), num(rear["jack_y"]));
        return {-1, -1};
    }
    int unmappedControls() const override { return lemusUnmapped(*this, processor); }
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<A3630>(); }
