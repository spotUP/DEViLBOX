/*
 * Tr606Adapter.cpp — upstream's TR-606 panel (machines/tr606/plugin/HardwareView.cpp and HardwareService.cpp) behind
 * LemusMachine.h.
 *
 * The functions between the two marks are upstream's machines/tr606/plugin/PluginProcessor.cpp (commit in
 * lemus-wasm/upstream/COMMIT), so names, ranges, texts and defaults are the plugin's own. Its knobs run 0 to 1; the table
 * (src/packages/lemus-tr606/machine.ts) has them 0 to 10 and its own order.
 */
#include "HardwareView.h"

#include "PanelScan.h"
#include "SystemFonts.h"
#include "Tr606SystemFonts.h"

#include <cmath>

// ── from upstream ──

namespace {
juce::String knobText(float v) { return juce::String(v * 10.0f, 2); }

// The knobs: parameter id, name, the Controls field, and the default rotation.
struct KnobSpec {
	const char *id, *name;
	double tr606::Controls::*field;
	float def;
};
const KnobSpec kKnobs[] = {
	{"ac_level", "Accent", &tr606::Controls::accent, 0.5f},
	{"bd_level", "Bass Drum", &tr606::Controls::bdLevel, 0.7f},
	{"sd_level", "Snare Drum", &tr606::Controls::sdLevel, 0.7f},
	{"tom_level", "L/H Tom", &tr606::Controls::tomLevel, 0.7f},
	{"cy_level", "Cymbal", &tr606::Controls::cyLevel, 0.7f},
	{"hh_level", "O/C Hihat", &tr606::Controls::hatLevel, 0.7f},
	{"volume", "Volume", &tr606::Controls::volume, 0.7f},
};

// MODE (SW4) in panel order, clockwise (docs/panel.json).
const char *const kModeNames[] = {"Track Write", "Track Play", "Pattern Play", "Pattern Write"};

// The TEMPO rotation that gives `bpm` (an end of the travel past it).
float tempoRotation(double bpm)
{
	double lo = 0, hi = 1;
	for (int k = 0; k < 60; ++k) {
		const double mid = (lo + hi) / 2;
		(tr606::TempoOsc::bpm(mid) < bpm ? lo : hi) = mid;
	}
	return float((lo + hi) / 2);
}
} // namespace

juce::AudioProcessorValueTreeState::ParameterLayout TR606Processor::createLayout()
{
	using namespace juce;
	auto number = [](const String &t) { return t.retainCharacters("-+.0123456789").getFloatValue(); };
	std::vector<std::unique_ptr<RangedAudioParameter>> p;
	for (const auto &k : kKnobs)
		p.push_back(std::make_unique<AudioParameterFloat>(
			ParameterID{k.id, 1}, k.name, NormalisableRange<float>(0.0f, 1.0f, 0.0f), k.def,
			AudioParameterFloatAttributes()
				.withStringFromValueFunction([](float v, int) { return knobText(v); })
				.withValueFromStringFunction([number](const String &t) { return jlimit(0.0f, 1.0f, number(t) / 10.0f); })));
	p.push_back(std::make_unique<AudioParameterFloat>(
		ParameterID{"tempo", 1}, "Tempo", NormalisableRange<float>(0.0f, 1.0f, 0.0f), tempoRotation(120.0),
		AudioParameterFloatAttributes()
			.withStringFromValueFunction([](float v, int) { return String(tr606::TempoOsc::bpm(v), 1) + " BPM"; })
			.withValueFromStringFunction([number](const String &t) { return tempoRotation(number(t)); })));
	p.push_back(std::make_unique<AudioParameterChoice>(ParameterID{kModeId, 1}, "Mode",
	                                                   StringArray(kModeNames, 4), 2));
	p.push_back(std::make_unique<AudioParameterChoice>(
		ParameterID{kInstrumentId, 1}, "Track / Instrument",
		StringArray{"1 AC", "2 BD", "3 SD", "4 LT", "5 HT", "6 CY", "7 OH", "8 CH"}, 0));
	p.push_back(std::make_unique<AudioParameterChoice>(ParameterID{kScaleId, 1}, "Scale", StringArray{"1", "2", "3", "4"}, 0));
	p.push_back(std::make_unique<AudioParameterBool>(ParameterID{"sync", 1}, "Sync to Host", false));
	return {p.begin(), p.end()};
}

// ── to here ──

namespace {
// The table's row of each of the plugin's parameters, in the order createLayout makes them
using P = TR606Processor;
constexpr int kRows[] = {P::v_ac_level, P::v_bd_level, P::v_sd_level, P::v_tom_level, P::v_cy_level, P::v_hh_level, P::v_volume, P::v_tempo,
    P::v_mode, P::v_instrument, P::v_scale, P::v_sync};
constexpr int kPluginParams = int(std::size(kRows)), kSwitches = 8; // the first of the parameters that are no knobs
constexpr int kTrimRows[tr606::service::kTrims] = {P::v_tm1, P::v_tm2, P::v_tm3, P::v_t1};
int paramOf(int row)
{
    for (int i = 0; i < kPluginParams; ++i)
        if (kRows[i] == row) return i;
    return -1;
}
int trimOf(int row)
{
    for (int i = 0; i < tr606::service::kTrims; ++i)
        if (kTrimRows[i] == row) return i;
    return -1;
}
} // namespace

TR606Processor::TR606Processor() : m_params(*this, nullptr, "TR606", createLayout())
{
    jassert(getParameters().size() == kPluginParams);
    listenToParameters();
}

void TR606Processor::parameterMoved(int index) { lemusValueChanged(kRows[index], value(kRows[index])); }

void TR606Processor::setKey(int key, bool down)
{
    if (key == RunStop)
    {
        if (!down) return;
        m_run = !m_run;
        lemusValueChanged(v_run, m_run ? 1.0f : 0.0f);
        return;
    }
    if (m_keys[size_t(key)] == down) return;
    m_keys[size_t(key)] = down;
    lemusValueChanged(v_key_1 + key, down ? 1.0f : 0.0f);
}

void TR606Processor::setService(const tr606::service::Settings& s)
{
    const auto before = m_service;
    m_service = s;
    for (int i = 0; i < tr606::service::kTrims; ++i)
        if (s.trims[size_t(i)] != before.trims[size_t(i)]) lemusValueChanged(kTrimRows[i], float(s.trims[size_t(i)] * 10));
}

// PluginProcessor.cpp trimReading; the noise's level is the voice board's own answer for this trim
double TR606Processor::trimReading(int trim) const
{
    using namespace tr606::service;
    const double at = m_service.trims[size_t(trim)];
    switch (trim)
    {
        case TM1: return m_service.trimOff(TM1) ? intClockSeconds(at) : tr606::Machine::kIrqSeconds;
        case TM2: return tp3FastSeconds(m_service.trimOff(TM2) ? tempoFixedOhms(at) : tr606::TempoOsc::kFixedOhms);
        case TM3:
            if (at != m_noiseTrim)
            {
                auto cal = tr606::unitCalibration();
                cal.tm3 = m_noiseTrim = at;
                tr606::VoiceBoard board;
                board.setCalibration(cal);
                board.prepare(48000);
                m_noiseRms = board.tp4Rms();
            }
            return m_noiseRms;
        default: return 1.0 / (m_service.trimOff(T1) ? cpuHz(at) : kCpuHz);
    }
}

float TR606Processor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index >= v_key_1) return m_keys[size_t(index - v_key_1)] ? 1.0f : 0.0f;
    if (index == v_run) return m_run ? 1.0f : 0.0f;
    if (const int trim = trimOf(index); trim >= 0) return float(m_service.trims[size_t(trim)] * 10);
    const int i = paramOf(index);
    return i < kSwitches ? parameterValue(i) * 10.0f : parameterValue(i);
}

void TR606Processor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    const bool on = value >= 0.5f;
    if (index >= v_key_1) m_keys[size_t(index - v_key_1)] = on;
    else if (index == v_run) m_run = on;
    else if (const int trim = trimOf(index); trim >= 0)
    {
        // The page's number is a float: near the factory's trim it is the factory's trim
        const double at = value / 10.0, factory = tr606::service::trimFactory(trim);
        m_service.trims[size_t(trim)] = std::abs(at - factory) < 1e-6 ? factory : at;
    }
    else
    {
        const int i = paramOf(index);
        setParameterValue(i, i < kSwitches ? value / 10.0f : value);
    }
}

TR606Processor::Snapshot TR606Processor::snapshot() const
{
    Snapshot s;
    s.power = powered();
    s.synced = m_bpm > 0;
    s.running = (m_run || s.synced) && s.power;
    s.run = s.running ? 1.0f : 0.0f;
    tr606::TempoOsc clock;
    if (m_service.trimOff(tr606::service::TM2)) clock.setFixedOhms(tr606::service::tempoFixedOhms(m_service.trims[tr606::service::TM2]));
    s.bpm = s.synced ? double(m_bpm) : clock.bpmAt(raw("tempo"));
    if (!s.power) return s;
    for (size_t i = 0; i < 16; ++i) s.steps[i] = (m_lamps >> i) & 1 ? 1.0f : 0.0f;
    for (size_t i = 0; i < 2; ++i) s.groups[i] = (m_lamps >> (16 + i)) & 1 ? 1.0f : 0.0f;
    for (int v = 0; v < tr606::kVoices; ++v)
        if ((m_lamps >> (19 + v)) & 1) s.sections[size_t(tr606::sectionOf(tr606::Voice(v)))] = 1;
    return s;
}

using tr606::HardwareView;
std::pair<int, int> lemusHitOf(const HardwareView&, juce::Point<float>);
template struct LemusHitAt<&HardwareView::hitAt>;

namespace {

struct Fonts : LemusSystemFonts
{
    Fonts()
    {
        add("Helvetica Neue", false, false, Tr606SystemFonts::NimbusSansRegular_ttf, Tr606SystemFonts::NimbusSansRegular_ttfSize);
        add("Helvetica Neue", true, false, Tr606SystemFonts::NimbusSansBold_ttf, Tr606SystemFonts::NimbusSansBold_ttfSize);
        add("Times New Roman", true, false, Tr606SystemFonts::NimbusRomanBold_ttf, Tr606SystemFonts::NimbusRomanBold_ttfSize);
        install();
    }
};

struct Tr606 : LemusMachine
{
    Fonts fonts; // before the view: it measures its legends when it is first drawn
    TR606Processor processor;
    HardwareView panel{processor};

    Tr606() { panel.setSize(HardwareView::kWidth, HardwareView::kHeight); }
    juce::Component& view() override { return panel; }
    int valueCount() const override { return P::vCount; }
    float value(int index) const override { return processor.value(index); }
    void setValue(int index, float value) override { processor.setFromPage(index, value); }
    void setLamps(int bits) override { processor.setLamps(bits); }
    void setLevel(int index, float value) override { processor.setReading(index, value); }
    void setRom(bool loaded) override { processor.setRom(loaded); }
    void idle() override // the view's timer is a private base ([expr.cast]); 30 times a second, as upstream
    {
        const auto now = juce::Time::getMillisecondCounter();
        if (now - m_last < 30) return;
        m_last = now;
        ((juce::Timer&) panel).timerCallback();
    }

    // The kinds of HardwareView::HitKind, in its order
    enum { None, Knob, Switch, Slide, Key, BarSync, BarHelp, BarService, Board, Drawer, TrimRow, Trimmer };
    LemusPlaces places() const
    {
        return lemusPlaces(HardwareView::kWidth, HardwareView::kHeight, [&](juce::Point<float> at) { return lemusHitOf(panel, at); });
    }
    // "value:<row of the table>", "service", "sync". The trimmers are where SERVICE has them, once it is open.
    juce::Point<float> place(const juce::String& part) const override { return placeIn(places(), part); }
    juce::Point<float> placeIn(const LemusPlaces& all, const juce::String& part) const
    {
        const auto scan = [&](int kind, int index = -1) {
            for (const auto& [hit, at] : all)
                if (hit.first == kind && (index < 0 || hit.second == index)) return at;
            return juce::Point<float>{-1, -1};
        };
        if (part == "service") return scan(BarService);
        if (part == "sync") return scan(BarSync);
        if (!part.startsWith("value:")) return {-1, -1};
        const int row = part.substring(6).getIntValue();
        if (row < 0 || row >= P::vCount) return {-1, -1};
        if (row == P::v_sync) return scan(BarSync);
        if (const int trim = trimOf(row); trim >= 0) return scan(TrimRow, trim);
        static constexpr const char* keys[] = {"clear", "function", "pattern_group", "tap"};
        const juce::String param = row == P::v_run ? "run_stop"
            : row >= P::v_key_clear ? juce::String(keys[row - P::v_key_clear])
            : row >= P::v_key_1 ? "step" + juce::String(row - P::v_key_1 + 1)
            : static_cast<juce::RangedAudioParameter*>(processor.getParameters()[paramOf(row)])->getParameterID();
        const auto& elements = HardwareView::elements();
        for (size_t i = 0; i < elements.size(); ++i)
            if (elements[i].param == param)
                for (const int kind : {Knob, Switch, Slide, Key})
                    if (const auto at = scan(kind, int(i)); at.x >= 0) return at;
        return {-1, -1};
    }
    int unmappedControls() const override
    {
        auto& v = const_cast<HardwareView&>(panel);
        std::vector<bool> seen(size_t(P::vCount), false);
        const auto look = [&] {
            const auto all = places();
            for (int i = 0; i < P::vCount; ++i) seen[size_t(i)] = seen[size_t(i)] || placeIn(all, "value:" + juce::String(i)).x >= 0;
        };
        look();
        v.showService(true);
        look();
        v.showService(false);
        return int(std::count(seen.begin(), seen.end(), false));
    }

private:
    juce::uint32 m_last = 0;
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Tr606>(); }
