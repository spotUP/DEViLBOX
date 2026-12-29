/*
 * Sh101Adapter.cpp — upstream's SH-101 panel (machines/sh101/plugin/HardwareView.cpp) behind LemusMachine.h.
 *
 * sliderText() and createLayout() are upstream's machines/sh101/plugin/PluginProcessor.cpp lines 10 and 43-103 (commit in
 * lemus-wasm/upstream/COMMIT), so names, ranges, texts and defaults are the plugin's own. Its sliders run 0 to 1; the table
 * (src/engine/lemus/sh101.ts) has them as the panel prints them, 0 to 10, and TUNE -5 to 5.
 */
#include "HardwareView.h"

#include "PanelData.h"
#include "SystemFonts.h"
#include "Sh101SystemFonts.h"

#include <cstring>

namespace {

using Id = SH101Processor::Id;
using Button = sh101::Machine::Button;

juce::String sliderText(float v) { return juce::String(v * 10.0f, 2); }

} // namespace

juce::AudioProcessorValueTreeState::ParameterLayout SH101Processor::createLayout()
{
	using namespace juce;
	auto number = [](const String &t) { return t.retainCharacters("-+.0123456789").getFloatValue(); };
	auto slider = [number](const char *id, const String &name, float def) {
		return std::make_unique<AudioParameterFloat>(
			ParameterID{id, 1}, name, NormalisableRange<float>(0.0f, 1.0f, 0.0f), def,
			AudioParameterFloatAttributes()
				.withStringFromValueFunction([](float v, int) { return sliderText(v); })
				.withValueFromStringFunction([number](const String &t) { return jlimit(0.0f, 1.0f, number(t) / 10.0f); }));
	};
	auto choice = [](const char *id, const String &name, const StringArray &items, int def) {
		return std::make_unique<AudioParameterChoice>(ParameterID{id, 1}, name, items, def);
	};
	std::vector<std::unique_ptr<RangedAudioParameter>> p;
	// MODULATOR
	p.push_back(slider(Id::lfoRate, "LFO Rate", 0.5f));
	p.push_back(choice(Id::lfoWave, "LFO Waveform", {"Triangle", "Square", "Random", "Noise"}, 0));
	// VCO
	p.push_back(slider(Id::vcoMod, "VCO Mod", 0.0f));
	p.push_back(choice(Id::range, "VCO Range", {"16'", "8'", "4'", "2'"}, 1));
	p.push_back(slider(Id::pulseWidth, "Pulse Width", 0.0f));
	p.push_back(choice(Id::pwmSource, "PWM Source", {"LFO", "Manual", "Env"}, 1));
	// SOURCE MIXER
	p.push_back(slider(Id::pulseLevel, "Pulse Level", 0.0f));
	p.push_back(slider(Id::sawLevel, "Saw Level", 1.0f));
	p.push_back(slider(Id::subLevel, "Sub Osc Level", 0.4f));
	p.push_back(slider(Id::noiseLevel, "Noise Level", 0.0f));
	p.push_back(choice(Id::subMode, "Sub Osc", {"1 Oct Down", "2 Oct Down", "2 Oct Down Pulse"}, 1));
	// VCF
	p.push_back(slider(Id::vcfFreq, "VCF Freq", 0.35f));
	p.push_back(slider(Id::vcfRes, "VCF Res", 0.3f));
	p.push_back(slider(Id::vcfEnv, "VCF Env", 0.5f));
	p.push_back(slider(Id::vcfMod, "VCF Mod", 0.0f));
	p.push_back(slider(Id::vcfKybd, "VCF Kybd", 0.5f));
	// VCA
	p.push_back(choice(Id::vcaMode, "VCA Mode", {"Env", "Gate"}, 0));
	// ENV
	p.push_back(slider(Id::attack, "Attack", 0.0f));
	p.push_back(slider(Id::decay, "Decay", 0.4f));
	p.push_back(slider(Id::sustain, "Sustain", 0.3f));
	p.push_back(slider(Id::release, "Release", 0.2f));
	p.push_back(choice(Id::trigger, "Env Trigger", {"Gate+Trig", "Gate", "LFO"}, 0));
	// Controller section
	p.push_back(slider(Id::volume, "Volume", 0.7f));
	p.push_back(std::make_unique<AudioParameterFloat>(
		ParameterID{Id::tune, 1}, "Tune", NormalisableRange<float>(0.0f, 1.0f, 0.0f), 0.5f,
		AudioParameterFloatAttributes()
			.withStringFromValueFunction([](float v, int) { return String((v - 0.5f) * 10.0f, 2); })
			.withValueFromStringFunction([number](const String &t) { return jlimit(0.0f, 1.0f, number(t) / 10.0f + 0.5f); })));
	p.push_back(slider(Id::portamento, "Portamento", 0.0f));
	p.push_back(choice(Id::portaMode, "Portamento Mode", {"On", "Auto", "Off"}, 2));
	p.push_back(slider(Id::bendVco, "Bend VCO", 0.2f));
	p.push_back(slider(Id::bendVcf, "Bend VCF", 0.0f));
	p.push_back(slider(Id::lfoModDepth, "Bend LFO Mod", 0.5f));
	p.push_back(choice(Id::transpose, "Transpose", {"L", "M", "H"}, 1));
	// Plugin
	p.push_back(std::make_unique<AudioParameterBool>(ParameterID{Id::sync, 1}, "Sync to Host", false));
	p.push_back(choice(Id::clockDiv, "Sync Clock", {"1/4", "1/8", "1/8T", "1/16", "1/16T", "1/32"}, 3));
	return {p.begin(), p.end()};
}

// ── The table's values: 0-29 upstream's parameters, then the lever, the pedal, POWER, the seven buttons, and upstream's last
// two parameters (SYNC and its step) ──

namespace {
constexpr int kSyncParam = SH101Processor::kPanelParams, kClockParam = kSyncParam + 1;
int paramOf(int value) { return value == SH101Processor::vSync ? kSyncParam : value == SH101Processor::vSyncClock ? kClockParam : value; }
int valueOf(int param) { return param == kSyncParam ? SH101Processor::vSync : param == kClockParam ? SH101Processor::vSyncClock : param; }
} // namespace

SH101Processor::SH101Processor() : m_params(*this, nullptr, "SH101", createLayout())
{
    jassert(getParameters().size() == kPanelParams + 2);
    listenToParameters();
}

bool SH101Processor::isChoice(int index) const
{
    return dynamic_cast<juce::AudioParameterFloat*>(getParameters()[index]) == nullptr;
}

void SH101Processor::parameterMoved(int index) { lemusValueChanged(valueOf(index), value(valueOf(index))); }

void SH101Processor::setPower(bool on)
{
    if (m_powered == on) return;
    m_powered = on;
    lemusValueChanged(vPower, on ? 1.0f : 0.0f);
}

void SH101Processor::setKey(int key, bool down)
{
    if (key < 0 || key >= sh101::Machine::kKeys || m_pressed[size_t(key)] == down) return;
    m_pressed[size_t(key)] = down;
    lemusNoteChanged(kLowestNote + key, down);
}

void SH101Processor::setButton(Button b, bool down)
{
    if (b >= Button::Count || m_buttons[size_t(b)] == down) return;
    m_buttons[size_t(b)] = down;
    lemusValueChanged(vFirstButton + int(b), down ? 1.0f : 0.0f);
}

void SH101Processor::setBender(double bend)
{
    bend = juce::jlimit(-1.0, 1.0, bend);
    if (m_bend == bend) return;
    m_bend = bend;
    lemusValueChanged(vBender, float(bend));
}

// The grip has a switch: pushed past the middle it is on.
void SH101Processor::setModPush(double push)
{
    push = juce::jlimit(0.0, 1.0, push);
    const bool was = m_push > 0.5, on = push > 0.5;
    m_push = push;
    if (was != on) lemusValueChanged(vModPush, on ? 1.0f : 0.0f);
}

SH101Processor::Snapshot SH101Processor::snapshot() const
{
    Snapshot s;
    for (size_t l = 0; l < s.leds.size(); ++l) s.leds[l] = (m_lamps >> (l + 1)) & 1 ? 1.0f : 0.0f; // bits 1-7, in Led's order
    s.keys = m_pressed;
    s.lines.gate = (m_lamps & 1) != 0;
    s.clock = (m_lamps & 0x100) != 0; // the MODULATOR's lamp
    s.synced = m_bpm > 0;
    s.bpm = m_bpm;
    s.bend = m_bend;
    s.modPush = m_push;
    s.powered = m_powered;
    return s;
}

float SH101Processor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index == vBender) return float(m_bend);
    if (index == vModPush) return m_push > 0.5 ? 1.0f : 0.0f;
    if (index == vHoldPedal) return m_pedal ? 1.0f : 0.0f;
    if (index == vPower) return m_powered ? 1.0f : 0.0f;
    if (index >= vFirstButton && index < vSync) return m_buttons[size_t(index - vFirstButton)] ? 1.0f : 0.0f;
    const int param = paramOf(index);
    const float v = parameterValue(param);
    return isChoice(param) ? v : index == kTune ? (v - 0.5f) * 10.0f : v * 10.0f;
}

void SH101Processor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    if (index == vBender) m_bend = juce::jlimit(-1.0f, 1.0f, value);
    else if (index == vModPush) m_push = value >= 0.5f ? 1.0 : 0.0;
    else if (index == vHoldPedal) m_pedal = value >= 0.5f;
    else if (index == vPower) m_powered = value >= 0.5f;
    else if (index >= vFirstButton && index < vSync) m_buttons[size_t(index - vFirstButton)] = value >= 0.5f;
    else
    {
        const int param = paramOf(index);
        setParameterValue(param, isChoice(param) ? value : index == kTune ? value / 10.0f + 0.5f : value / 10.0f);
    }
}

namespace {

using View = sh101::HardwareView;
namespace data = sh101::panel;

// The faces the view asks the computer for (SystemFonts.h): its legends are Helvetica Bold.
struct Fonts : LemusSystemFonts
{
    Fonts()
    {
        add("Helvetica Neue", true, false, Sh101SystemFonts::NimbusSansBold_ttf, Sh101SystemFonts::NimbusSansBold_ttfSize);
        install();
    }
};

struct Sh101 : LemusMachine
{
    Fonts fonts; // before the view: it measures its legend face when it is first drawn
    SH101Processor processor;
    View panel{processor};

    juce::Component& view() override { return panel; }
    int valueCount() const override { return SH101Processor::vCount; }
    float value(int index) const override { return processor.value(index); }
    void setValue(int index, float value) override { processor.setFromPage(index, value); }
    void setLamps(int bits) override { processor.setLamps(bits); }
    void setLevel(int index, float value) override { processor.setReading(index, value); }
    void setRom(bool loaded) override { processor.setRom(loaded); }
    // The view's timer is a private base and has no call for tools; a C cast reaches a private base ([expr.cast]).
    void idle() override { ((juce::Timer&) panel).timerCallback(); }

    static juce::Point<float> centre(const data::Element& e)
    {
        return juce::Point<float>((e.box[0] + e.box[2]) / 2, (e.box[1] + e.box[3]) / 2) * View::kPxPerMm;
    }
    static juce::Point<float> find(data::PType type, const char* param, const char* label)
    {
        for (const auto& e : data::elements)
            if (e.type == type && (param == nullptr || std::strcmp(e.param, param) == 0) && (label == nullptr || std::strcmp(e.label, label) == 0))
                return centre(e);
        return {-1, -1};
    }

    // Where the view takes a click for POWER. Upstream's constructor (HardwareView.cpp lines 174-188, commit in
    // lemus-wasm/upstream/COMMIT) lets the cases of the elements it has nothing to do for fall through to POWER's, so its
    // POWER is the last of those in the panel data: the right arrow head under the bender, not the rocker it draws.
    // Reported in the hand-over of 2026-12-29; the view stays as upstream has it. "power:drawn" is the rocker.
    static juce::Point<float> powerPlace()
    {
        using T = data::PType;
        juce::Point<float> at{-1, -1};
        for (const auto& e : data::elements)
            if (e.type == T::Case || e.type == T::Region || e.type == T::Groove || e.type == T::Line || e.type == T::Text || e.type == T::Scale
                || e.type == T::Jack || e.type == T::Ring || e.type == T::Dot || e.type == T::Arrow || e.type == T::Arc || e.type == T::Power)
                at = centre(e);
        return at;
    }

    // "value:<row of the table>", "key:<0-31>", "sync" (the bar's button); -1, -1 for what the top of the unit has not
    // (the HOLD pedal's jack takes a pedal).
    juce::Point<float> place(const juce::String& part) const override
    {
        using T = data::PType;
        static const char* const kButtons[] = {"load", "play", "arpDown", "arpUpDown", "arpUp", "hold", "keyTranspose"}; // upstream's buttonNames
        if (part == "sync")
        {
            lemus::panel::Bar bar{View::kWidth, View::kPanelHeight, View::kBarHeight};
            return bar[bar.add(160, "")].getCentre();
        }
        if (part.startsWith("key:"))
        {
            const int key = part.substring(4).getIntValue();
            for (const auto& e : data::elements)
                if (e.type == T::Key && juce::roundToInt(e.v[0]) == key)
                    return juce::Point<float>((e.box[0] + e.box[2]) / 2, e.box[3] - 8.0f) * View::kPxPerMm; // below the black keys
            return {-1, -1};
        }
        if (part == "power:drawn") return find(T::Power, nullptr, nullptr);
        if (!part.startsWith("value:")) return {-1, -1};
        const int index = part.substring(6).getIntValue();
        if (index < 0 || index >= SH101Processor::vCount || index == SH101Processor::vHoldPedal) return {-1, -1};
        if (index == SH101Processor::vBender || index == SH101Processor::vModPush) return find(T::Bender, nullptr, nullptr);
        if (index == SH101Processor::vPower) return powerPlace();
        if (index == SH101Processor::vSync || index == SH101Processor::vSyncClock) return place("sync");
        if (index >= SH101Processor::vFirstButton) return find(T::Button, nullptr, kButtons[index - SH101Processor::vFirstButton]);
        const auto id = static_cast<juce::RangedAudioParameter*>(processor.getParameters()[index])->getParameterID();
        for (const auto& e : data::elements)
            if (e.param[0] != 0 && id == e.param) return centre(e);
        return {-1, -1};
    }
    // Rows of the table without a place on the panel, the pedal's jack apart
    int unmappedControls() const override
    {
        int n = 0;
        for (int i = 0; i < SH101Processor::vCount; ++i)
            n += i != SH101Processor::vHoldPedal && place("value:" + juce::String(i)).x < 0;
        return n;
    }
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Sh101>(); }
