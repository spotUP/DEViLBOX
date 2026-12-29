/*
 * MinimoogAdapter.cpp — upstream's Minimoog panel (machines/minimoog/plugin/HardwareView.cpp) behind LemusMachine.h.
 *
 * The dial texts, the lists and layout() are upstream's machines/minimoog/plugin/PluginProcessor.cpp lines 12-20 and
 * 36-114 (commit in lemus-wasm/upstream/COMMIT), so names, ranges, texts and defaults are the plugin's own.
 */
#include "HardwareView.h"
#include "SystemFonts.h"

#include "MinimoogSystemFonts.h"

namespace {
using Id = MinimoogProcessor::Id;

// The panel's dials: 0-10 on most knobs, -5..+5 on CUTOFF FREQUENCY and TUNE, -7..+7 on the
// OSCILLATOR-2/3 FREQUENCY knobs (semitones, as the dials print them).
juce::String dial10(float v) { return juce::String(v * 10.0f, 2); }
juce::String dial5(float v) { return juce::String((v - 0.5f) * 10.0f, 2); }
juce::String dial7(float v) { return juce::String((v - 0.5f) * 14.0f, 2); }

const juce::StringArray kRanges{"LO", "32'", "16'", "8'", "4'", "2'"};
const juce::StringArray kWaves12{"Triangle", "Shark tooth", "Sawtooth", "Square", "Wide rectangle", "Narrow rectangle"};
const juce::StringArray kWaves3{"Triangle", "Reverse sawtooth", "Sawtooth", "Square", "Wide rectangle", "Narrow rectangle"};
} // namespace

juce::AudioProcessorValueTreeState::ParameterLayout MinimoogProcessor::layout()
{
	using namespace juce;
	auto number = [](const String &t) { return t.retainCharacters("-+.0123456789").getFloatValue(); };
	auto knob = [number](const char *id, const String &name, float def) {
		return std::make_unique<AudioParameterFloat>(
			ParameterID{id, 1}, name, NormalisableRange<float>(0.0f, 1.0f, 0.0f), def,
			AudioParameterFloatAttributes()
				.withStringFromValueFunction([](float v, int) { return dial10(v); })
				.withValueFromStringFunction([number](const String &t) { return jlimit(0.0f, 1.0f, number(t) / 10.0f); }));
	};
	auto knobCentred = [number](const char *id, const String &name, float span, String (*text)(float)) {
		return std::make_unique<AudioParameterFloat>(
			ParameterID{id, 1}, name, NormalisableRange<float>(0.0f, 1.0f, 0.0f), 0.5f,
			AudioParameterFloatAttributes()
				.withStringFromValueFunction([text](float v, int) { return text(v); })
				.withValueFromStringFunction([number, span](const String &t) { return jlimit(0.0f, 1.0f, number(t) / span + 0.5f); }));
	};
	auto choice = [](const char *id, const String &name, const StringArray &items, int def) {
		return std::make_unique<AudioParameterChoice>(ParameterID{id, 1}, name, items, def);
	};
	auto rocker = [](const char *id, const String &name, bool def) {
		return std::make_unique<AudioParameterBool>(ParameterID{id, 1}, name, def);
	};
	std::vector<std::unique_ptr<RangedAudioParameter>> p;
	// CONTROLLERS
	p.push_back(knobCentred(Id::tune, "Tune", 10.0f, dial5));
	p.push_back(knob(Id::glide, "Glide", 0.0f));
	p.push_back(knob(Id::modMix, "Modulation Mix", 0.0f));
	p.push_back(rocker(Id::oscMod, "Oscillator Modulation", false));
	p.push_back(rocker(Id::osc3Control, "Osc 3 Control", true));
	// OSCILLATOR BANK
	p.push_back(choice(Id::range1, "Osc 1 Range", kRanges, 3));
	p.push_back(choice(Id::range2, "Osc 2 Range", kRanges, 3));
	p.push_back(choice(Id::range3, "Osc 3 Range", kRanges, 3));
	p.push_back(knobCentred(Id::freq2, "Osc 2 Frequency", 14.0f, dial7));
	p.push_back(knobCentred(Id::freq3, "Osc 3 Frequency", 14.0f, dial7));
	p.push_back(choice(Id::wave1, "Osc 1 Waveform", kWaves12, 2));
	p.push_back(choice(Id::wave2, "Osc 2 Waveform", kWaves12, 2));
	p.push_back(choice(Id::wave3, "Osc 3 Waveform", kWaves3, 2));
	// MIXER
	p.push_back(knob(Id::vol1, "Osc 1 Volume", 1.0f));
	p.push_back(rocker(Id::on1, "Osc 1 On", true));
	p.push_back(knob(Id::volExt, "External Input Volume", 0.0f));
	p.push_back(rocker(Id::onExt, "External Input On", false));
	p.push_back(knob(Id::vol2, "Osc 2 Volume", 0.0f));
	p.push_back(rocker(Id::on2, "Osc 2 On", false));
	p.push_back(knob(Id::volNoise, "Noise Volume", 0.0f));
	p.push_back(rocker(Id::onNoise, "Noise On", false));
	p.push_back(choice(Id::noise, "Noise", {"White", "Pink"}, 0));
	p.push_back(knob(Id::vol3, "Osc 3 Volume", 0.0f));
	p.push_back(rocker(Id::on3, "Osc 3 On", false));
	// MODIFIERS
	p.push_back(rocker(Id::filterMod, "Filter Modulation", false));
	p.push_back(rocker(Id::kbd1, "Keyboard Control 1", false));
	p.push_back(rocker(Id::kbd2, "Keyboard Control 2", false));
	p.push_back(knobCentred(Id::cutoff, "Cutoff Frequency", 10.0f, dial5));
	p.push_back(knob(Id::emphasis, "Emphasis", 0.0f));
	p.push_back(knob(Id::amount, "Amount of Contour", 0.0f));
	p.push_back(knob(Id::fAttack, "Filter Attack Time", 0.0f));
	p.push_back(knob(Id::fDecay, "Filter Decay Time", 0.4f));
	p.push_back(knob(Id::fSustain, "Filter Sustain Level", 0.5f));
	p.push_back(knob(Id::lAttack, "Loudness Attack Time", 0.0f));
	p.push_back(knob(Id::lDecay, "Loudness Decay Time", 0.4f));
	p.push_back(knob(Id::lSustain, "Loudness Sustain Level", 1.0f));
	// OUTPUT
	p.push_back(knob(Id::volume, "Volume", 0.7f));
	p.push_back(rocker(Id::mainOut, "Main Output", true));
	p.push_back(rocker(Id::a440, "A-440", false));
	// PHONES VOLUME sets the headphone amplifier's level only: the plugin's output is HIGH OUTPUT.
	p.push_back(knob(Id::phones, "Phones Volume", 0.5f));
	p.push_back(rocker(Id::power, "Power", true));
	// Not a panel control: a cable from PHONES into EXT SIGNAL INPUT (the feedback patch).
	p.push_back(rocker(Id::phonesToExt, "Phones to Ext. Signal Cable", false));
	// LEFT-HAND CONTROLLER: named as the mixer's ON rockers are ("Glide" alone is the knob)
	p.push_back(rocker(Id::decay, "Decay On", false));
	p.push_back(rocker(Id::glideOn, "Glide On", false));
	return {p.begin(), p.end()};
}

MinimoogProcessor::MinimoogProcessor() : m_params(*this, nullptr, "MINIMOOG", layout())
{
    jassert(getParameters().size() == kParams);
    listenToParameters();
}

void MinimoogProcessor::setKey(int key, bool down)
{
    if (key < 0 || key >= minimoog::kKeys || m_snapshot.keys[size_t(key)] == down) return;
    m_snapshot.keys[size_t(key)] = down;
    lemusNoteChanged(minimoog::kLowKeyNote + key, down);
}

void MinimoogProcessor::setPitchWheel(double w)
{
    w = w < 0 ? 0.5 : juce::jmin(1.0, w);
    if (m_snapshot.pitchWheel == w) return;
    m_snapshot.pitchWheel = w;
    lemusValueChanged(vPitchWheel, value(vPitchWheel));
}

void MinimoogProcessor::setModWheel(double w)
{
    w = juce::jlimit(0.0, 1.0, w);
    if (m_snapshot.modWheel == w) return;
    m_snapshot.modWheel = w;
    lemusValueChanged(vModWheel, value(vModWheel));
}

// Our table has a knob in the units its dial prints; upstream's parameter runs from 0 to 1.
static juce::Range<float> dialOf(const juce::AudioProcessorParameter* p)
{
    const auto* knob = dynamic_cast<const juce::AudioParameterFloat*>(p);
    if (knob == nullptr) return {0.0f, 1.0f};
    const auto id = knob->getParameterID();
    if (id == Id::tune || id == Id::cutoff) return {-5.0f, 5.0f};
    if (id == Id::freq2 || id == Id::freq3) return {-7.0f, 7.0f};
    return {0.0f, 10.0f};
}

float MinimoogProcessor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index == vPitchWheel) return float(m_snapshot.pitchWheel * 2 - 1);
    if (index == vModWheel) return float(m_snapshot.modWheel);
    const auto dial = dialOf(getParameters()[index]);
    return dial.getStart() + dial.getLength() * parameterValue(index);
}

void MinimoogProcessor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    if (index == vPitchWheel) m_snapshot.pitchWheel = juce::jlimit(0.0, 1.0, (double(value) + 1) / 2);
    else if (index == vModWheel) m_snapshot.modWheel = juce::jlimit(0.0f, 1.0f, value);
    else
    {
        const auto dial = dialOf(getParameters()[index]);
        setParameterValue(index, (value - dial.getStart()) / dial.getLength());
    }
}

namespace {

using View = minimoog::HardwareView;

struct Minimoog : LemusMachine
{
    LemusSystemFonts fonts;
    MinimoogProcessor processor;
    std::unique_ptr<View> panel;

    Minimoog()
    {
        // The rear's legends: "Helvetica", else the computer's plain face
        fonts.add(juce::Font::getDefaultSansSerifFontName().toRawUTF8(), true, false, MinimoogSystemFonts::NimbusSansBold_ttf,
                  MinimoogSystemFonts::NimbusSansBold_ttfSize);
        fonts.install();
        panel = std::make_unique<View>(processor);
    }

    juce::Component& view() override { return *panel; }
    int valueCount() const override { return MinimoogProcessor::vCount; }
    float value(int index) const override { return processor.value(index); }
    void setValue(int index, float value) override { processor.setFromPage(index, value); }
    void setLamps(int bits) override { processor.setLamps(bits); }
    void idle() override { panel->timerCallbackForTests(); }

    // A parameter's id ("cutoff"), "key:12", "pitch_bend", "mod_wheel", "lamp_overload", "ext" and "rear" (the bar's
    // buttons) and "rear:input" (INPUT EXT. SIGNAL on the rear)
    juce::Point<float> place(const juce::String& part) const override
    {
        if (part == "ext") return panel->extInPill() * View::kPxPerMm;
        if (part == "rear") return panel->rearPill() * View::kPxPerMm;
        if (part.startsWith("rear:")) return View::rearJackCentre(part.fromFirstOccurrenceOf(":", false, false)) * View::kPxPerMm;
        for (const auto& e : View::elements())
        {
            if (e.key >= 0 ? part == "key:" + juce::String(e.key)
                           : (e.paramId != nullptr && part == e.paramId) || (e.type == "wheel" && part == e.param) || part == e.id)
                return (e.key >= 0 ? e.outline.getBounds().getCentre().withY(e.outline.getBounds().getBottom() - 6.0f) : e.centre) * View::kPxPerMm;
        }
        return {-1, -1};
    }
    int unmappedControls() const override { return lemusUnmapped(*this, processor); }
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Minimoog>(); }
