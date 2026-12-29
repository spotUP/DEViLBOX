/*
 * ProOneAdapter.cpp — upstream's Pro-One panel (machines/proone/plugin/HardwareView.cpp) behind LemusMachine.h.
 *
 * The parameter helpers and layout() are upstream's machines/proone/plugin/PluginProcessor.cpp lines 12-37 and
 * 42-110 (commit in lemus-wasm/upstream/COMMIT), so names, ranges, texts and defaults are the plugin's own.
 */
#include "HardwareView.h"

#include "ProOnePanel.h"

#include <cmath>
#include <map>

namespace {

using Layout = juce::AudioProcessorValueTreeState::ParameterLayout;

// A knob on the panel's 0-10 scale.
void knob(Layout &l, const char *id, const char *name, float def)
{
	const auto attrs = juce::AudioParameterFloatAttributes().withStringFromValueFunction([](float v, int) { return juce::String(v, 2); });
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(id, 1), name, juce::NormalisableRange<float>(0.0f, 10.0f), def, attrs));
}
// A knob printed 5..0..5 about its centre (MASTER TUNE): the same 0-10 travel underneath (sessions
// unchanged), its value shown as the panel reads it, -5.00 to +5.00.
void knobCentred(Layout &l, const char *id, const char *name, float def)
{
	const auto attrs = juce::AudioParameterFloatAttributes()
	                       .withStringFromValueFunction([](float v, int) {
		                       const float c = v - 5.0f;
		                       return std::abs(c) < 0.005f ? juce::String("0.00") : (c > 0 ? "+" : "") + juce::String(c, 2);
	                       })
	                       .withValueFromStringFunction([](const juce::String &t) { return juce::jlimit(0.0f, 10.0f, t.getFloatValue() + 5.0f); });
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(id, 1), name, juce::NormalisableRange<float>(0.0f, 10.0f), def, attrs));
}
void toggle(Layout &l, const char *id, const char *name, bool def) { l.add(std::make_unique<juce::AudioParameterBool>(juce::ParameterID(id, 1), name, def)); }
void choice(Layout &l, const char *id, const char *name, juce::StringArray items, int def)
{
	l.add(std::make_unique<juce::AudioParameterChoice>(juce::ParameterID(id, 1), name, items, def));
}

} // namespace

// Every control on the panel, as docs/circuit/README.md lists them. Defaults: a plain saw patch.
Layout ProOneProcessor::layout()
{
	const proone::Controls d;
	Layout l;
	// OSCILLATOR A
	knob(l, "osca_freq", "OSC A Frequency", float(d.oscAFreq));
	choice(l, "osca_octave", "OSC A Octave", {"1", "2", "3", "4"}, d.oscAOctave);
	toggle(l, "osca_saw", "OSC A Sawtooth", d.oscASaw);
	toggle(l, "osca_pulse", "OSC A Pulse", d.oscAPulse);
	knob(l, "osca_pw", "OSC A Pulse Width", float(d.oscAPw));
	toggle(l, "osca_sync", "OSC A Sync", d.oscASync);
	// OSCILLATOR B
	knob(l, "oscb_freq", "OSC B Frequency", float(d.oscBFreq));
	choice(l, "oscb_octave", "OSC B Octave", {"1", "2", "3", "4"}, d.oscBOctave);
	toggle(l, "oscb_saw", "OSC B Sawtooth", d.oscBSaw);
	toggle(l, "oscb_tri", "OSC B Triangle", d.oscBTri);
	toggle(l, "oscb_pulse", "OSC B Pulse", d.oscBPulse);
	knob(l, "oscb_pw", "OSC B Pulse Width", float(d.oscBPw));
	toggle(l, "oscb_lofreq", "OSC B Lo Freq", d.oscBLoFreq);
	toggle(l, "oscb_kybd", "OSC B Kybd", d.oscBKybd);
	// GLIDE
	knob(l, "glide", "Glide Rate", float(d.glide));
	toggle(l, "glide_auto", "Glide Auto", d.glideAuto);
	// MIXER
	knob(l, "mix_a", "Mixer OSC A", float(d.mixA));
	knob(l, "mix_b", "Mixer OSC B", float(d.mixB));
	knob(l, "mix_noise", "Mixer Noise/Ext", float(d.mixNoise));
	// FILTER
	knob(l, "cutoff", "Filter Cutoff", float(d.cutoff));
	knob(l, "resonance", "Filter Resonance", float(d.resonance));
	knob(l, "filt_env", "Filter Envelope Amount", float(d.filtEnvAmt));
	knob(l, "filt_kbd", "Filter Keyboard Amount", float(d.filtKbdAmt));
	knob(l, "filt_a", "Filter Attack", float(d.filtA));
	knob(l, "filt_d", "Filter Decay", float(d.filtD));
	knob(l, "filt_s", "Filter Sustain", float(d.filtS));
	knob(l, "filt_r", "Filter Release", float(d.filtR));
	// AMPLIFIER
	knob(l, "amp_a", "Amp Attack", float(d.ampA));
	knob(l, "amp_d", "Amp Decay", float(d.ampD));
	knob(l, "amp_s", "Amp Sustain", float(d.ampS));
	knob(l, "amp_r", "Amp Release", float(d.ampR));
	// MODULATION
	knob(l, "lfo_freq", "LFO Frequency", float(d.lfoFreq));
	toggle(l, "lfo_saw", "LFO Sawtooth", d.lfoSaw);
	toggle(l, "lfo_tri", "LFO Triangle", d.lfoTri);
	toggle(l, "lfo_square", "LFO Square", d.lfoSquare);
	const juce::StringArray route{"Wheel", "Direct"}, dest{"Wheel", "Off", "Direct"};
	knob(l, "mod_fenv", "Mod Filter Env Amount", float(d.modFiltEnvAmt));
	choice(l, "route_fenv", "Mod Filter Env Route", route, int(d.routeFiltEnv));
	knob(l, "mod_oscb", "Mod OSC B Amount", float(d.modOscBAmt));
	choice(l, "route_oscb", "Mod OSC B Route", route, int(d.routeOscB));
	knob(l, "mod_lfo", "Mod LFO Amount", float(d.modLfoAmt));
	choice(l, "route_lfo", "Mod LFO Route", route, int(d.routeLfo));
	choice(l, "dest_osca_freq", "Mod to OSC A Freq", dest, int(d.destOscAFreq));
	choice(l, "dest_osca_pw", "Mod to OSC A PW", dest, int(d.destOscAPw));
	choice(l, "dest_oscb_freq", "Mod to OSC B Freq", dest, int(d.destOscBFreq));
	choice(l, "dest_oscb_pw", "Mod to OSC B PW", dest, int(d.destOscBPw));
	choice(l, "dest_filter", "Mod to Filter", dest, int(d.destFilter));
	// MODE
	toggle(l, "retrig", "Mode Retrig", d.retrig);
	toggle(l, "repeat", "Mode Repeat/Ext", d.repeat);
	toggle(l, "drone", "Drone", d.drone);
	// SEQUENCER, ARPEGGIATOR
	choice(l, "seq", "Sequencer", {"Seq 1", "Off", "Seq 2"}, int(d.seq));
	toggle(l, "record", "Sequencer Record", d.record);
	choice(l, "arp", "Arpeggiator", {"Up", "Off", "Up/Down"}, int(d.arp));
	// MASTER
	knob(l, "volume", "Volume", float(d.volume));
	knobCentred(l, "tune", "Master Tune", float(d.masterTune));
	return l;
}

ProOneProcessor::ProOneProcessor() : m_params(*this, nullptr, "proone", layout())
{
    jassert(getParameters().size() == kParams);
    listenToParameters();
}

void ProOneProcessor::setKey(int key, bool down)
{
    if (key < 0 || key >= proone::Board::kKeys || m_pressed[size_t(key)] == down) return;
    m_pressed[size_t(key)] = down;
    lemusNoteChanged(kLowestNote + key, down);
}

void ProOneProcessor::setWheels(double pitch, double mod)
{
    pitch = juce::jlimit(-1.0, 1.0, pitch);
    mod = juce::jlimit(0.0, 1.0, mod);
    const auto before = m_wheels;
    m_wheels = {pitch, mod};
    if (before.pitch != pitch) lemusValueChanged(vPitchWheel, float(pitch));
    if (before.mod != mod) lemusValueChanged(vModWheel, float(mod));
}

void ProOneProcessor::setPowered(bool on)
{
    if (m_powered == on) return;
    m_powered = on;
    lemusValueChanged(vPower, on ? 1.0f : 0.0f);
}

ProOneProcessor::Display ProOneProcessor::display() const
{
    Display d;
    d.keys = m_pressed;
    d.gate = (m_lamps & 1) != 0;
    return d;
}

float ProOneProcessor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index < kParams) return parameterValue(index);
    if (index == vPitchWheel) return float(m_wheels.pitch);
    if (index == vModWheel) return float(m_wheels.mod);
    return m_powered ? 1.0f : 0.0f;
}

void ProOneProcessor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    if (index < kParams) setParameterValue(index, value);
    else if (index == vPitchWheel) m_wheels.pitch = juce::jlimit(-1.0f, 1.0f, value);
    else if (index == vModWheel) m_wheels.mod = juce::jlimit(0.0f, 1.0f, value);
    else m_powered = value >= 0.5f;
}

namespace {

using View = proone::HardwareView;

// Each parameter's control in docs/panel.json: upstream's paramOf() (HardwareView.cpp lines 132-154) the other way
// round. For place() only; the view finds its parameters by its own table.
const std::map<juce::String, const char*> kControlOf = {
    {"mod_fenv", "kn_mod_filenv"}, {"mod_oscb", "kn_mod_oscb"}, {"mod_lfo", "kn_mod_lfo"}, {"osca_freq", "kn_osca_freq"},
    {"osca_pw", "kn_osca_pw"}, {"mix_a", "kn_mix_osca"}, {"mix_b", "kn_mix_oscb"}, {"mix_noise", "kn_mix_noise"},
    {"cutoff", "kn_f_cutoff"}, {"resonance", "kn_f_res"}, {"filt_env", "kn_f_envamt"}, {"filt_kbd", "kn_f_kbamt"},
    {"filt_a", "kn_f_attack"}, {"filt_d", "kn_f_decay"}, {"filt_s", "kn_f_sustain"}, {"filt_r", "kn_f_release"},
    {"oscb_freq", "kn_oscb_freq"}, {"oscb_pw", "kn_oscb_pw"}, {"glide", "kn_glide_rate"}, {"lfo_freq", "kn_lfo_freq"},
    {"amp_a", "kn_a_attack"}, {"amp_d", "kn_a_decay"}, {"amp_s", "kn_a_sustain"}, {"amp_r", "kn_a_release"},
    {"tune", "kn_master_tune"}, {"volume", "kn_volume"}, {"osca_octave", "rs_osca_octave"}, {"oscb_octave", "rs_oscb_octave"},
    {"route_fenv", "sw_route_filenv"}, {"route_oscb", "sw_route_oscb"}, {"route_lfo", "sw_route_lfo"},
    {"dest_osca_freq", "sw_dest_osca_freq"}, {"dest_osca_pw", "sw_dest_osca_pw"}, {"dest_oscb_freq", "sw_dest_oscb_freq"},
    {"dest_oscb_pw", "sw_dest_oscb_pw"}, {"dest_filter", "sw_dest_filter"}, {"osca_saw", "sw_osca_saw"},
    {"osca_pulse", "sw_osca_pulse"}, {"osca_sync", "sw_osca_sync"}, {"oscb_saw", "sw_oscb_saw"}, {"oscb_tri", "sw_oscb_tri"},
    {"oscb_pulse", "sw_oscb_pulse"}, {"oscb_lofreq", "sw_oscb_lofreq"}, {"oscb_kybd", "sw_oscb_kybd"},
    {"glide_auto", "sw_glide_auto"}, {"lfo_saw", "sw_lfo_saw"}, {"lfo_tri", "sw_lfo_tri"}, {"lfo_square", "sw_lfo_pulse"},
    {"seq", "sw_seq_bank"}, {"record", "sw_seq_record"}, {"arp", "sw_arp"}, {"retrig", "sw_mode_retrig"},
    {"repeat", "sw_mode_repeat"}, {"drone", "sw_mode_drone"},
};

struct ProOne : LemusMachine
{
    ProOneProcessor processor;
    View panel{processor};
    juce::var data = juce::JSON::parse(juce::String::fromUTF8(ProOnePanel::panel_json, ProOnePanel::panel_jsonSize));

    ProOne() { panel.setSize(View::kWidth, View::kHeight); } // upstream: its editor does this

    juce::Component& view() override { return panel; }
    int valueCount() const override { return ProOneProcessor::vCount; }
    float value(int index) const override { return processor.value(index); }
    void setValue(int index, float value) override { processor.setFromPage(index, value); }
    void setLamps(int bits) override { processor.setLamps(bits); }
    void idle() override { panel.timerCallbackForTests(); }

    // A parameter's id ("osca_freq"), "key:12", "wheel_pitch", "wheel_mod", "gate" (the lamp), "rear" (the bar's button)
    // and, of the rear view, "power".
    juce::Point<float> place(const juce::String& part) const override
    {
        const auto num = [](const juce::var& v) { return float(double(v)); };
        const auto mm = [](float x, float y) { return juce::Point<float>(x, y) * View::kPxPerMm; };
        const auto centre = [&](const juce::var& box) { return mm((num(box[0]) + num(box[2])) / 2, (num(box[1]) + num(box[3])) / 2); };
        if (part == "rear")
        {
            lemus::panel::Bar bar{View::kWidth, View::kPanelHeight, View::kBarHeight};
            bar.add(lemus::panel::inputPillWidth("AUDIO IN"), "");
            return bar[bar.add(lemus::panel::Bar::kRear, "")].getCentre();
        }
        if (part == "power") // as upstream's paintRear() places the rocker
        {
            const auto& rear = data["rear_panel"];
            const float oy = (View::kTopMm - num(rear["face"]["z"][1])) / 2;
            for (const auto& i : *rear["items"].getArray())
            {
                if (i["type"].toString() != "switch" || i["kind"].toString() != "rocker") continue;
                const float x = i["x_seen_from_rear"].isArray() ? (num(i["x_seen_from_rear"][0]) + num(i["x_seen_from_rear"][1])) / 2
                                                                : 653.0f - (num(i["x"][0]) + num(i["x"][1])) / 2;
                return mm(x, oy + (num(i["z"][0]) + num(i["z"][1])) / 2);
            }
            return {-1, -1};
        }
        const auto control = kControlOf.find(part);
        const auto id = control != kControlOf.end() ? juce::String(control->second) : part == "gate" ? juce::String("led_gate") : part;
        for (const auto& e : *data["elements"].getArray())
        {
            const auto type = e["type"].toString();
            if (type == "key" ? part == "key:" + juce::String(int(e["key"])) : e["id"].toString() == id && type != "text") return centre(e["bbox"]);
        }
        return {-1, -1};
    }
    int unmappedControls() const override { return panel.unmappedControls(); }
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<ProOne>(); }
