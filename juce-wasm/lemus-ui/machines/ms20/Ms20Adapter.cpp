/*
 * Ms20Adapter.cpp — upstream's MS-20 panel (machines/ms20/plugin/HardwareView.cpp) behind LemusMachine.h.
 *
 * The parameter helpers and layout() are upstream's machines/ms20/plugin/PluginProcessor.cpp lines 12-44 and
 * 63-117 (commit in lemus-wasm/upstream/COMMIT), so names, ranges, texts and defaults are the plugin's own.
 */
#include "HardwareView.h"

#include <cmath>

namespace {

using Layout = juce::AudioProcessorValueTreeState::ParameterLayout;

// A knob on its printed scale, to two decimals (a tenth is too coarse to tune by).
void knob(Layout &l, const char *id, const char *name, float def, float lo = 0.0f, float hi = 10.0f,
          juce::AudioParameterFloatAttributes attrs = juce::AudioParameterFloatAttributes().withStringFromValueFunction([](float v, int) {
	          return juce::String(v, 2);
          }))
{
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(id, 1), name, juce::NormalisableRange<float>(lo, hi), def, attrs));
}
// A centre-zero knob (-10..10) as its scale prints it, -5 to +5, to `decimals` places (the knob
// itself is continuous: VCO 2 PITCH's 0.1 on the scale is about 27 cents, so it reads to 0.01).
void centredKnob(Layout &l, const char *id, const char *name, float def, int decimals = 2)
{
	knob(l, id, name, def, -10.0f, 10.0f,
	     juce::AudioParameterFloatAttributes()
	         .withStringFromValueFunction([decimals](float v, int) {
		         const float half = v / 2;
		         return std::abs(half) < 0.5f * std::pow(10.0f, float(-decimals)) ? juce::String(0.0f, decimals)
		                                                                          : (half > 0 ? "+" : "") + juce::String(half, decimals);
	         })
	         .withValueFromStringFunction([](const juce::String &t) { return t.trim().trimCharactersAtStart("+").getFloatValue() * 2; }));
}
// VOLUME: its counter-clockwise click is POWER OFF.
void volumeKnob(Layout &l, const char *id, const char *name, float def)
{
	knob(l, id, name, def, 0.0f, 10.0f,
	     juce::AudioParameterFloatAttributes()
	         .withStringFromValueFunction([](float v, int) { return v < Ms20Processor::kPowerOffBelow ? juce::String("POWER OFF") : juce::String(v, 2); })
	         .withValueFromStringFunction([](const juce::String &t) { return t.containsIgnoreCase("OFF") ? 0.0f : t.getFloatValue(); }));
}
void choice(Layout &l, const char *id, const char *name, juce::StringArray items, int def)
{
	l.add(std::make_unique<juce::AudioParameterChoice>(juce::ParameterID(id, 1), name, items, def));
}

} // namespace

// Every control on the panel (core/controls.h). Defaults: the manual's "normal setting" with VCO 1's
// sawtooth at 8' through an open low-pass.
Layout Ms20Processor::layout()
{
	const ms20::Controls d;
	Layout l;
	// VCO 1
	choice(l, "vco1_wave", "VCO 1 Wave Form", {"Triangle", "Sawtooth", "Pulse", "White Noise"}, int(d.vco1Wave));
	knob(l, "vco1_pw", "VCO 1 PW", float(d.vco1Pw));
	choice(l, "vco1_scale", "VCO 1 Scale", {"32'", "16'", "8'", "4'"}, d.vco1Scale);
	// VCO 2
	choice(l, "vco2_wave", "VCO 2 Wave Form", {"Sawtooth", "Square", "Narrow Pulse", "Ring"}, int(d.vco2Wave));
	centredKnob(l, "vco2_pitch", "VCO 2 Pitch", float(d.vco2Pitch));
	choice(l, "vco2_scale", "VCO 2 Scale", {"16'", "8'", "4'", "2'"}, d.vco2Scale);
	// VCO common
	knob(l, "portamento", "Portamento", float(d.portamento));
	centredKnob(l, "master_tune", "Master Tune", float(d.masterTune));
	knob(l, "fm_mg", "FM MG/T.EXT", float(d.fmMg));
	knob(l, "fm_eg1", "FM EG 1/EXT", float(d.fmEg1));
	// VCO MIXER
	knob(l, "vco1_level", "VCO 1 Level", float(d.vco1Level));
	knob(l, "vco2_level", "VCO 2 Level", float(d.vco2Level));
	// VC HPF
	knob(l, "hpf_cutoff", "HPF Cutoff Freq", float(d.hpfCutoff));
	knob(l, "hpf_peak", "HPF Peak", float(d.hpfPeak));
	knob(l, "hpf_mg", "HPF MG/T.EXT", float(d.hpfMg));
	knob(l, "hpf_eg2", "HPF EG 2/EXT", float(d.hpfEg2));
	// VC LPF
	knob(l, "lpf_cutoff", "LPF Cutoff Freq", float(d.lpfCutoff));
	knob(l, "lpf_peak", "LPF Peak", float(d.lpfPeak));
	knob(l, "lpf_mg", "LPF MG/T.EXT", float(d.lpfMg));
	knob(l, "lpf_eg2", "LPF EG 2/EXT", float(d.lpfEg2));
	// MODULATION GENERATOR
	knob(l, "mg_wave", "MG Wave Form", float(d.mgWave));
	knob(l, "mg_freq", "MG Frequency", float(d.mgFreq));
	// EG 1
	knob(l, "eg1_delay", "EG 1 Delay Time", float(d.eg1Delay));
	knob(l, "eg1_attack", "EG 1 Attack Time", float(d.eg1Attack));
	knob(l, "eg1_release", "EG 1 Release Time", float(d.eg1Release));
	// EG 2
	knob(l, "eg2_hold", "EG 2 Hold Time", float(d.eg2Hold));
	knob(l, "eg2_attack", "EG 2 Attack Time", float(d.eg2Attack));
	knob(l, "eg2_decay", "EG 2 Decay Time", float(d.eg2Decay));
	knob(l, "eg2_sustain", "EG 2 Sustain Level", float(d.eg2Sustain));
	knob(l, "eg2_release", "EG 2 Release Time", float(d.eg2Release));
	// VOLUME
	volumeKnob(l, "volume", "Volume", float(d.volume));
	// EXTERNAL SIGNAL PROCESSOR
	knob(l, "esp_level", "ESP Signal Level", float(d.espLevel));
	knob(l, "esp_lowcut", "ESP Low Cut Freq", float(d.espLowCut));
	knob(l, "esp_highcut", "ESP High Cut Freq", float(d.espHighCut));
	knob(l, "esp_cvadj", "ESP CV Adjust", float(d.espCvAdj));
	knob(l, "esp_threshold", "ESP Threshold Level", float(d.espThreshold));
	return l;
}

// A cable as the parameter table holds it: 0 none, 1.. the outputs in panel order, last the audio input.
static constexpr int kOutputs = ms20::kJacks - ms20::kFirstOutput;
static float cableValue(uint8_t from)
{
    if (from == ms20::Patch::kNone) return 0;
    return from == ms20::kHostInput ? float(kOutputs + 1) : float(from - ms20::kFirstOutput + 1);
}
static uint8_t cableFrom(float value)
{
    const int v = juce::roundToInt(value);
    if (v < 1 || v > kOutputs + 1) return ms20::Patch::kNone;
    return uint8_t(v == kOutputs + 1 ? ms20::kHostInput : ms20::kFirstOutput + v - 1);
}

Ms20Processor::Ms20Processor() : m_params(*this, nullptr, "ms20", layout())
{
    jassert(getParameters().size() == kParams);
    listenToParameters();
}

void Ms20Processor::setKey(int key, bool down)
{
    if (key < 0 || key >= ms20::Machine::kKeys || m_pressed[size_t(key)] == down) return;
    m_pressed[size_t(key)] = down;
    lemusNoteChanged(kLowestNote + key, down);
}

void Ms20Processor::setWheel(double wheel)
{
    wheel = juce::jlimit(-1.0, 1.0, wheel);
    if (m_manual.wheel == wheel) return;
    m_manual.wheel = wheel;
    lemusValueChanged(vWheel, float(wheel));
}

void Ms20Processor::setMomentary(bool down)
{
    if (m_manual.momentary == down) return;
    m_manual.momentary = down;
    lemusValueChanged(vMomentary, down ? 1.0f : 0.0f);
}

void Ms20Processor::setRev2(bool on)
{
    if (m_rev2 == on) return;
    m_rev2 = on;
    lemusValueChanged(vFilterRev, on ? 1.0f : 0.0f);
}

void Ms20Processor::setPatch(const ms20::Patch& patch)
{
    const auto before = m_patch;
    m_patch = patch;
    for (size_t i = 0; i < patch.from.size(); ++i)
        if (patch.from[i] != before.from[i]) lemusValueChanged(vFirstInput + int(i), cableValue(patch.from[i]));
}

Ms20Processor::Display Ms20Processor::display() const
{
    Display d;
    d.keys = m_pressed;
    d.leds.kbd = (m_lamps & 1) != 0;
    d.leds.mg = (m_lamps & 2) != 0;
    d.leds.espPeak = (m_lamps & 4) != 0;
    d.leds.espTrig = (m_lamps & 8) != 0;
    return d;
}

float Ms20Processor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index < kParams) return parameterValue(index);
    if (index == vWheel) return float(m_manual.wheel);
    if (index == vMomentary) return m_manual.momentary ? 1.0f : 0.0f;
    if (index == vFilterRev) return m_rev2 ? 1.0f : 0.0f;
    return cableValue(m_patch.from[size_t(index - vFirstInput)]);
}

void Ms20Processor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    if (index < kParams) setParameterValue(index, value);
    else if (index == vWheel) m_manual.wheel = juce::jlimit(-1.0f, 1.0f, value);
    else if (index == vMomentary) m_manual.momentary = value >= 0.5f;
    else if (index == vFilterRev) m_rev2 = value >= 0.5f;
    else m_patch.from[size_t(index - vFirstInput)] = cableFrom(value);
}

namespace {

struct Ms20 : LemusMachine
{
    Ms20Processor processor;
    ms20::HardwareView panel{processor};

    Ms20() { panel.setSize(ms20::HardwareView::kWidth, ms20::HardwareView::kHeight); } // upstream: its editor does this

    juce::Component& view() override { return panel; }
    int valueCount() const override { return Ms20Processor::vCount; }
    float value(int index) const override { return processor.value(index); }
    void setValue(int index, float value) override { processor.setFromPage(index, value); }
    void setLamps(int bits) override { processor.setLamps(bits); }
    void idle() override { panel.timerCallbackForTests(); }
    juce::Point<float> place(const juce::String& part) const override { return panel.placeForTests(part); }
    int unmappedControls() const override { return panel.unmappedControls(); }
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Ms20>(); }
