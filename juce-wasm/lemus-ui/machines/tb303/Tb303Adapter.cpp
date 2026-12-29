/*
 * Tb303Adapter.cpp — upstream's TB-303 panel (machines/tb303/plugin/HardwareView.cpp and HardwareService.cpp) behind
 * LemusMachine.h.
 *
 * The functions between the two marks are upstream's machines/tb303/plugin/PluginProcessor.cpp (commit in
 * lemus-wasm/upstream/COMMIT), so names, ranges, texts, defaults and the units' trims are the plugin's own. Its knobs run
 * 0 to 1; the table (src/engine/lemus/tb303.ts) has them 0 to 10, TUNING -5 to 5, and its own order.
 */
#include "HardwareView.h"

#include "PanelData.h"
#include "PowerSwitch.h"
#include "SystemFonts.h"
#include "Tb303SystemFonts.h"

#include <cmath>
#include <cstring>

// ── from upstream ──

namespace {
juce::String knobText(float v) { return juce::String(v * 10.0f, 2); }


// FULL CUT OFF (SERVICE, PARTS: VR3's law): how high the cutoff reaches at full CUT OFF (the ring at
// full RESONANCE, no env mod), 1.2 to 3 kHz, as a unit whose CUT OFF pot has the share of its
// track at mid rotation that gets there (TM3 still holds cutoff centre). Real units spread upwards
// from Din Sync's ~1.4 kHz (the measured unit's own law); the pot's printed
// law (15 % at mid) gives ~2.4 kHz, Whittle's typical unit ~2.5. It ships at 2.3 kHz (decided
// 2026-12-07): about where the recorded units' own pots land once calibrated to the service notes'
// 2.0 ms (2.0-2.7 kHz), and where model 1 shipped. The measured unit's own law gives kUnitTopHz at the
// factory's TM3; the measured units themselves, trimmed slower, reach 1.4-1.5 kHz.
constexpr float kTopLowHz = 1200, kTopHighHz = 3000, kTopDefaultHz = 2300, kUnitTopHz = 1848;

// The pot law against the top it gives, at each model's unit: (log Hz, log share at mid), Hz
// rising. Worked out once, on the message thread (the parameter layout asks first).
const std::vector<std::pair<double, double>> &topLaw(int model)
{
	static const auto laws = [] {
		std::array<std::vector<std::pair<double, double>>, TB303Processor::kModelVersion> all;
		for (int m = 1; m <= TB303Processor::kModelVersion; ++m) {
			auto c = tb303::unitCalibration(m);
			if (m >= 2) // at the factory's TM3 (model 1: the unit's own ring)
				c.vcfRingHz = tb303::trims::tm3RingHz(TB303Processor::trimDefaults(m).tm3);
			std::vector<double> mids{c.taperAMid}; // the unit's own law exactly, and a grid around it
			for (double x = 0.6; x > 0.003; x *= 0.94)
				if (std::abs(x / c.taperAMid - 1) > 0.01)
					mids.push_back(x);
			std::sort(mids.begin(), mids.end(), std::greater<>());
			auto &pts = all[size_t(m - 1)];
			for (double x : mids) {
				c.cutoffTaperMid = x;
				pts.push_back({std::log(tb303::fullCutOffHz(c)), std::log(x)});
			}
		}
		return all;
	}();
	return laws[size_t(std::clamp(model, 1, TB303Processor::kModelVersion) - 1)];
}

double potMidForTop(double hz, int model)
{
	const auto &law = topLaw(model);
	const double x = std::log(hz);
	if (x <= law.front().first)
		return std::exp(law.front().second);
	for (size_t i = 1; i < law.size(); ++i)
		if (x <= law[i].first) {
			const double t = (x - law[i - 1].first) / (law[i].first - law[i - 1].first);
			return std::exp(law[i - 1].second + t * (law[i].second - law[i - 1].second));
		}
	return std::exp(law.back().second);
}
} // namespace

std::array<double, 4> TB303Processor::unitTrims(tb303::Unit u)
{
	namespace tr = tb303::trims;
	const auto d = trimDefaults(tb303::unitModel(u));
	if (u == tb303::Unit::Factory || u == tb303::factoryOfModel(tb303::unitModel(u))) // Factory, or as an older model had it
		return {d.tm3, d.tm4, d.tm5, double(kTopDefaultHz)};
	const auto &def = tb303::unitDef(u);
	const double tm5 = std::abs(def.octave - 2) < 1e-9 ? d.tm5 : tr::tm5For(def.octave);
	const double tm4 = def.tuneCents == 0 && tm5 == d.tm5 ? d.tm4 : tr::tm4For(def.tuneCents, tm5);
	return {tr::tm3For(1000 / def.ringMs), tm4, tm5, def.fullCutOffHz};
}

juce::AudioProcessorValueTreeState::ParameterLayout TB303Processor::createLayout()
{
	using namespace juce;
	auto number = [](const String &t) { return t.retainCharacters("-+.0123456789").getFloatValue(); };
	auto knob = [number](const char *id, const String &name, float def) {
		return std::make_unique<AudioParameterFloat>(
			ParameterID{id, 1}, name, NormalisableRange<float>(0.0f, 1.0f, 0.0f), def,
			AudioParameterFloatAttributes()
				.withStringFromValueFunction([](float v, int) { return knobText(v); })
				.withValueFromStringFunction([number](const String &t) { return jlimit(0.0f, 1.0f, number(t) / 10.0f); }));
	};
	std::vector<std::unique_ptr<RangedAudioParameter>> p;
	p.push_back(knob("tuning", "Tuning", 0.5f));
	p.push_back(knob("cutoff", "Cut Off Freq", 0.5f));
	p.push_back(knob("resonance", "Resonance", 0.5f));
	p.push_back(knob("envmod", "Env Mod", 0.5f));
	p.push_back(knob("decay", "Decay", 0.5f));
	p.push_back(knob("accent", "Accent", 0.5f));
	p.push_back(std::make_unique<AudioParameterFloat>(
		ParameterID{"volume", 1}, "Volume", NormalisableRange<float>(0.0f, 1.0f, 0.0f), 0.7f,
		AudioParameterFloatAttributes()
			.withStringFromValueFunction([](float v, int) { return v < PowerSwitch::kOnFrom ? String("Off") : knobText(v); })
			.withValueFromStringFunction([number](const String &t) {
				return t.trim().equalsIgnoreCase("off") ? 0.0f : jlimit(0.0f, 1.0f, number(t) / 10.0f);
			})));
	p.push_back(std::make_unique<AudioParameterChoice>(ParameterID{"waveform", 1}, "Waveform", StringArray{"Saw", "Square"}, 0));
	p.push_back(std::make_unique<AudioParameterFloat>(
		ParameterID{"tempo", 1}, "Tempo", NormalisableRange<float>(0.0f, 1.0f, 0.0f), 0.42f,
		AudioParameterFloatAttributes().withStringFromValueFunction(
			[](float v, int) { return String(tempoBpm(v), 1) + " BPM"; })));
	p.push_back(std::make_unique<AudioParameterChoice>(
		ParameterID{kModeId, 1}, "Mode", StringArray{"Track Write", "Track Play", "Pattern Play", "Pattern Write"}, 2));
	p.push_back(std::make_unique<AudioParameterChoice>(
		ParameterID{kTrackId, 1}, "Track / Patt. Group",
		StringArray{"1 (I)", "2 (I)", "3 (II)", "4 (II)", "5 (III)", "6 (III)", "7 (IV)"}, 0));
	p.push_back(std::make_unique<AudioParameterBool>(ParameterID{"sync", 1}, "Sync to Host", false));
	// The service trimmers (SERVICE on the bar), as rotations; not automatable, as on the board.
	// Each one's text is what it alone sets, from its trimmed value.
	namespace tr = tb303::trims;
	const tr::Trims nominal = trimDefaults();
	auto trim = [](const char *id, const String &name, double def, std::function<String(double)> text) {
		return std::make_unique<AudioParameterFloat>(
			ParameterID{id, 1}, name, NormalisableRange<float>(0.0f, 1.0f, 0.0f), float(def),
			AudioParameterFloatAttributes().withAutomatable(false).withStringFromValueFunction(
				[text](float v, int) { return text(double(v)); }));
	};
	p.push_back(trim("tm1", "TM1 Tempo", nominal.tm1, [](double v) { return String(8.3333 * tr::tempoRScale(v), 2) + " ms"; }));
	p.push_back(trim("tm2", "TM2 Int Clock", nominal.tm2, [](double v) { return String(1e3 * tr::irqSeconds(v), 2) + " ms"; }));
	p.push_back(trim("tm3", "TM3 VCF Freq", nominal.tm3, [](double v) { return String(1e3 / tr::tm3RingHz(v), 2) + " ms"; }));
	p.push_back(trim("tm4", "TM4 Tune", nominal.tm4, [](double v) {
		const double c = 1200 * std::log2(tr::iRef(v, 1) / tr::iRef(tr::kTm4Nominal, 1));
		return (c >= 0 ? "+" : "") + String(c, 1) + " cents";
	}));
	p.push_back(trim("tm5", "TM5 Width", nominal.tm5, [](double v) { return String(1 / tr::width(v), 3) + " V/oct"; }));
	p.push_back(trim("tm6", "TM6 CV", nominal.tm6, [](double v) { return String(5.3333 * tr::cvRef(v), 3) + " V"; }));
	NormalisableRange<float> top(kTopLowHz, kTopHighHz);
	top.setSkewForCentre(std::sqrt(kTopLowHz * kTopHighHz)); // even in octaves along the bar
	p.push_back(std::make_unique<AudioParameterFloat>(
		ParameterID{"fullcutoff", 1}, "Full Cut Off", top, kTopDefaultHz,
		AudioParameterFloatAttributes()
			.withStringFromValueFunction([](float hz, int) { return String(hz / 1000, 2) + " kHz"; })
			.withValueFromStringFunction([](const String &s) {
				// "2.5 kHz", "2500 Hz", "2.5" (kHz below 100): what older scenes and sessions name.
				const double v = s.retainCharacters("0123456789.").getDoubleValue();
				return float(s.containsIgnoreCase("k") || v < 100 ? v * 1000 : v);
			})));
	// The unit on the bench (SERVICE, UNIT): which TB-303's parts. Last, so sessions and hosts that
	// count the parameters keep theirs; not automatable, as a unit isn't swapped mid-song.
	StringArray units;
	for (int u = 0; u < tb303::kUnitCount; ++u)
		units.add(tb303::unitDef(tb303::Unit(u)).name);
	p.push_back(std::make_unique<AudioParameterChoice>(ParameterID{"unit", 1}, "Unit", units, 0,
	                                                   AudioParameterChoiceAttributes().withAutomatable(false)));
	return {p.begin(), p.end()};
}

double TB303Processor::tempoBpm(double knob, double rScale)
{
	// Period proportional to (R_fixed + R_pot); TEMPO is 1M C-taper (reverse log), CW = fast.
	// R_fixed (R18 + TM1) is trimmed so full CW is 300 BPM; full CCW is 40 BPM.
	constexpr double rFixed = 1e6 * 40.0 / 260.0;
	constexpr double b = 32.11;
	const double x = 1 - std::clamp(knob, 0.0, 1.0);
	const double rPot = 1e6 * (std::pow(b, x) - 1) / (b - 1);
	return 300.0 * rFixed / (rFixed * rScale + rPot);
}

tb303::trims::Trims TB303Processor::trims() const
{
	const auto nominal = trimDefaults(modelVersion());
	const double def[6] = {nominal.tm1, nominal.tm2, nominal.tm3, nominal.tm4, nominal.tm5, nominal.tm6};
	double v[6];
	for (size_t i = 0; i < 6; ++i)
		v[i] = trimAtFactory(int(i)) ? def[i] : double(raw(kTrimIds[i]));
	return {v[0], v[1], v[2], v[3], v[4], v[5]};
}

bool TB303Processor::trimAtFactory(int i) const
{
	const auto nominal = trimDefaults(modelVersion());
	const double def[6] = {nominal.tm1, nominal.tm2, nominal.tm3, nominal.tm4, nominal.tm5, nominal.tm6};
	return std::abs(double(raw(kTrimIds[i])) - def[i]) < 1e-4;
}

void TB303Processor::readScope(int channel, float *dst, int n, uint32_t end) const
{
	n = juce::jlimit(0, kScopeFrames / 2, n);
	if (m_bench == nullptr) {
		std::fill_n(dst, n, 0.0f);
		return;
	}
	const auto &ring = m_bench->scope[size_t(channel)];
	for (int i = 0; i < n; ++i)
		dst[i] = ring[size_t((end - uint32_t(n) + uint32_t(i)) & uint32_t(kScopeFrames - 1))];
}

juce::String TB303Processor::hzText(double hz)
{
	return hz >= 1000 ? juce::String(hz / 1000, 2) + " kHz" : juce::String(juce::roundToInt(hz)) + " Hz";
}

void TB303Processor::chooseUnit(tb303::Unit u)
{
	const auto t = unitTrims(u);
	auto set = [this](const char *id, float v01) {
		if (auto *p = m_params.getParameter(id)) {
			p->beginChangeGesture();
			p->setValueNotifyingHost(v01);
			p->endChangeGesture();
		}
	};
	auto *top = dynamic_cast<juce::RangedAudioParameter *>(m_params.getParameter("fullcutoff"));
	auto *un = dynamic_cast<juce::RangedAudioParameter *>(m_params.getParameter("unit"));
	set("unit", un->convertTo0to1(float(int(u))));
	set("tm3", float(t[0]));
	set("tm4", float(t[1]));
	set("tm5", float(t[2]));
	set("fullcutoff", top->convertTo0to1(float(t[3])));
}

// ── to here ──

namespace {
// The table's row of each of the plugin's parameters, in the order createLayout makes them
using P = TB303Processor;
constexpr int kRows[] = {P::vTuning, P::vCutoff, P::vResonance, P::vEnvMod, P::vDecay, P::vAccent, P::vVolume, P::vWaveform, P::vTempo,
                         P::vMode, P::vTrack, P::vSync, P::vTm1, P::vTm2, P::vTm3, P::vTm4, P::vTm5, P::vTm6, P::vFullCutoff, P::vUnit};
constexpr int kPluginParams = int(std::size(kRows));
int paramOf(int row)
{
    for (int i = 0; i < kPluginParams; ++i)
        if (kRows[i] == row) return i;
    return -1;
}
// The units of the table, in its order (lemus-wasm/src/machines/tb303.cpp kUnits)
constexpr tb303::Unit kUnits[] = {tb303::Unit::Factory, tb303::Unit::DinSync, tb303::Unit::Adolf, tb303::Unit::KaiTracid,
                                  tb303::Unit::AcidvoiceRe303, tb303::Unit::FactoryV1, tb303::Unit::FactoryV2, tb303::Unit::FactoryV3};
constexpr bool isKnob(int row)
{
    return row <= P::vVolume || (row >= P::vTm3 && row <= P::vTempo);
}
} // namespace

TB303Processor::TB303Processor() : m_params(*this, nullptr, "TB303", createLayout())
{
    jassert(getParameters().size() == kPluginParams);
    listenToParameters();
}

tb303::trims::Trims TB303Processor::trimDefaults(int model) // PluginProcessor.h lines 109-114
{
    tb303::trims::Trims t;
    t.tm3 = tb303::trims::tm3For(model >= 2 ? 500.0 : tb303::unitCalibration(1).vcfRingHz);
    return t;
}

tb303::Unit TB303Processor::unit() const
{
    return tb303::Unit(juce::jlimit(0, tb303::kUnitCount - 1, juce::roundToInt(raw("unit"))));
}

void TB303Processor::parameterMoved(int index) { lemusValueChanged(kRows[index], value(kRows[index])); }

void TB303Processor::setKey(tb303::Machine::Key k, bool down)
{
    if (m_keys[size_t(k)] == down) return;
    m_keys[size_t(k)] = down;
    lemusValueChanged(vFirstKey + int(k), down ? 1.0f : 0.0f);
}

void TB303Processor::toggleRun()
{
    m_run = !m_run;
    lemusValueChanged(vRun, m_run ? 1.0f : 0.0f);
}

float TB303Processor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index >= vFirstKey) return m_keys[size_t(index - vFirstKey)] ? 1.0f : 0.0f;
    if (index == vRun) return m_run ? 1.0f : 0.0f;
    if (index == vUnit)
    {
        // parameterValue: the raw value unit() reads is written after the listeners have heard of it
        const auto at = std::find(std::begin(kUnits), std::end(kUnits), tb303::Unit(juce::roundToInt(parameterValue(paramOf(vUnit)))));
        return at == std::end(kUnits) ? 0.0f : float(at - std::begin(kUnits));
    }
    const float v = parameterValue(paramOf(index));
    return index == vTuning ? (v - 0.5f) * 10.0f : isKnob(index) ? v * 10.0f : v;
}

void TB303Processor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    if (index >= vFirstKey) m_keys[size_t(index - vFirstKey)] = value >= 0.5f;
    else if (index == vRun) m_run = value >= 0.5f;
    else if (index == vUnit) setParameterValue(paramOf(index), float(int(kUnits[juce::jlimit(0, int(std::size(kUnits)) - 1, juce::roundToInt(value))])));
    else setParameterValue(paramOf(index), index == vTuning ? value / 10.0f + 0.5f : isKnob(index) ? value / 10.0f : value);
}

// Bits 0-21 the lamps (tb303.ts), 22-28 the note at the voice, 29 ACCENT, 30 SLIDE
void TB303Processor::setLamps(int bits)
{
    m_lamps = bits;
    const auto was = m_lines;
    m_lines.gate = (bits & 1) != 0;
    if ((bits >> 22) != 0) m_lines.note = (bits >> 22) & 127; // nothing has played yet: as the voice rests
    m_lines.accent = (bits >> 29) & 1;
    m_lines.slide = (bits >> 30) & 1;
    if (m_lines.gate && (!was.gate || (m_lines.note != was.note && !m_lines.slide))) ++m_triggers;
}

TB303Processor::Snapshot TB303Processor::snapshot() const
{
    Snapshot s;
    s.powered = raw("volume") >= PowerSwitch::kOnFrom;
    s.synced = m_bpm > 0;
    s.running = m_run;
    s.bpm = s.synced ? double(m_bpm) : tempoBpm(raw("tempo"), tb303::trims::tempoRScale(trims().tm1));
    if (s.powered)
    {
        for (size_t l = 0; l < s.leds.size(); ++l) s.leds[l] = (m_lamps >> (l + 1)) & 1 ? 1.0f : 0.0f;
        if (!m_rom) s.leds[size_t(tb303::Machine::Led::Run)] = m_run ? 1.0f : 0.0f; // the flip-flop's own, no CPU in it
    }
    s.lines = m_lines;
    if (m_bench != nullptr) s.probe = m_bench->voice.probe();
    s.cvRef = tb303::trims::cvRef(trims().tm6);
    s.rate = kBenchRate;
    return s;
}

void TB303Processor::setScopeOn(bool on)
{
    if (on == (m_bench != nullptr)) return;
    m_bench = on ? std::make_unique<Bench>() : nullptr;
    if (on)
        for (auto& c : m_bench->scope) c.assign(size_t(kScopeFrames), 0.0f);
}

// The circuit since the last frame, as upstream's processBlock, renderVoice and applyCalibration run it for the scope
void TB303Processor::runBench()
{
    if (m_bench == nullptr) return;
    auto& b = *m_bench;
    const auto t = trims();
    std::vector<float> settings;
    for (const auto* p : getParameters()) settings.push_back(p->getValue());
    const bool first = b.settings.empty();
    if (settings != b.settings)
    {
        b.settings = settings;
        const int model = modelVersion();
        auto c = tb303::unitCalibration(model);
        tb303::applyUnitParts(unit(), model, c);
        if (model >= 2 || t.tm3 != trimDefaults(model).tm3) c.vcfRingHz = tb303::trims::tm3RingHz(t.tm3);
        c.vcoScale = tb303::trims::vcoScale(t);
        c.tuneCents = tb303::trims::tuneCents(t);
        const float top = raw("fullcutoff");
        c.cutoffTaperMid = model >= 2 && std::abs(top - kUnitTopHz) < 0.5f ? 0.0 : potMidForTop(top, model);
        b.voice.setCalibration(c);
        tb303::Controls k;
        k.tuning = raw("tuning"); k.cutoff = raw("cutoff"); k.resonance = raw("resonance"); k.envMod = raw("envmod");
        k.decay = raw("decay"); k.accent = raw("accent"); k.volume = raw("volume"); k.square = raw("waveform") > 0.5f;
        b.voice.setControls(k);
    }
    const double now = juce::Time::getMillisecondCounterHiRes();
    if (first) b.voice.prepare(kBenchRate);
    const int n = first ? 0 : int(juce::jlimit(0.0, 0.05, (now - b.last) / 1000) * kBenchRate);
    b.last = now;
    if (n == 0 || raw("volume") < PowerSwitch::kOnFrom) return;
    b.voice.setLines(m_lines, m_triggers);
    std::vector<float> out(size_t(n), 0.0f), taps[kScopeChannels];
    for (auto& tap : taps) tap.assign(size_t(n), 0.0f);
    b.voice.render(out.data(), n, taps[ScopeS1].data(), taps[ScopeTp6].data());
    const double bpm = tempoBpm(raw("tempo"), tb303::trims::tempoRScale(t.tm1)), scan = tb303::trims::irqSeconds(t.tm2);
    for (int i = 0; i < n; ++i)
    {
        taps[ScopeTp1][size_t(i)] = b.clock.advance(1 / kBenchRate, bpm, m_run && m_bpm == 0) ? 6.0f : 0.0f;
        b.irq = std::fmod(b.irq + 1 / kBenchRate, scan); // Machine::tick, tp2: only with the CPU's ROM, as upstream
        taps[ScopeTp2][size_t(i)] = m_rom && b.irq >= 0.15e-3 ? 6.0f : 0.0f;
        for (size_t c = 0; c < kScopeChannels; ++c)
            b.scope[c][size_t(m_scopeWrite & uint32_t(kScopeFrames - 1))] = taps[c][size_t(i)];
        ++m_scopeWrite;
    }
}

namespace {

// The faces the view asks the computer for (SystemFonts.h)
struct Fonts : LemusSystemFonts
{
    Fonts()
    {
        add("Helvetica Neue", false, false, Tb303SystemFonts::NimbusSansRegular_ttf, Tb303SystemFonts::NimbusSansRegular_ttfSize);
        add("Helvetica Neue", true, false, Tb303SystemFonts::NimbusSansBold_ttf, Tb303SystemFonts::NimbusSansBold_ttfSize);
        add("Times New Roman", true, false, Tb303SystemFonts::NimbusRomanBold_ttf, Tb303SystemFonts::NimbusRomanBold_ttfSize);
        add("Times New Roman", true, true, Tb303SystemFonts::NimbusRomanBoldItalic_ttf, Tb303SystemFonts::NimbusRomanBoldItalic_ttfSize);
        install();
    }
};

// The service view has no call for tools that says where its controls are. An explicit instantiation may name private
// members ([temp.spec.general]), so these two pointers reach them without a change to the view.
template <auto Track, auto Arrow>
struct ServicePlaces
{
    friend juce::Rectangle<float> trimTrackOf(const HardwareView& v, int i) { return (v.*Track)(i); }
    friend juce::Rectangle<float> unitArrowOf(const HardwareView& v, int dir) { return (v.*Arrow)(dir); }
};
juce::Rectangle<float> trimTrackOf(const HardwareView&, int);
juce::Rectangle<float> unitArrowOf(const HardwareView&, int);
template struct ServicePlaces<&HardwareView::trimTrack, &HardwareView::unitArrow>;

struct Tb303 : LemusMachine
{
    Fonts fonts; // before the view: it measures its legends when it is first drawn
    TB303Processor processor;
    HardwareView panel{processor};

    juce::Component& view() override { return panel; }
    int valueCount() const override { return TB303Processor::vCount; }
    float value(int index) const override { return processor.value(index); }
    void setValue(int index, float value) override { processor.setFromPage(index, value); }
    void setLamps(int bits) override { processor.setLamps(bits); }
    void setLevel(int index, float value) override { processor.setReading(index, value); }
    void setRom(bool loaded) override { processor.setRom(loaded); }
    // The view's timer is a private base and has no call for tools; a C cast reaches a private base ([expr.cast]).
    // It runs 30 times a second upstream; SERVICE redraws on every call, so not more often than that here.
    void idle() override
    {
        processor.runBench();
        const auto now = juce::Time::getMillisecondCounter();
        if (panel.service() && now - m_last < 30) return;
        m_last = now;
        ((juce::Timer&) panel).timerCallback();
    }

    static juce::Point<float> find(const char* id)
    {
        for (const auto& e : panel::elements)
            if (std::strcmp(e.id, id) == 0)
                return juce::Point<float>((e.x0 + e.x1) / 2, (e.y0 + e.y1) / 2) * HardwareView::kPxPerMm;
        return {-1, -1};
    }

    // "value:<row of the table>", "service" (the bar's button). The trimmers, the part and the unit are where SERVICE has
    // them, once it is open; "unit:next" is the arrow beside the unit's name.
    juce::Point<float> place(const juce::String& part) const override
    {
        using V = TB303Processor;
        if (part == "service" || part == "sync")
        {
            lemus::panel::Bar bar{HardwareView::kWidth, HardwareView::kPanelHeight, HardwareView::kBarHeight};
            const int sync = bar.add(lemus::panel::Bar::kSync, ""), service = bar.add(lemus::panel::Bar::kService);
            return bar[part == "sync" ? sync : service].getCentre();
        }
        if (part == "unit:next") return unitArrowOf(panel, 1).getCentre();
        if (!part.startsWith("value:")) return {-1, -1};
        static const char* const kKeys[] = {"key_C", "key_Cs", "key_D", "key_Ds", "key_E", "key_F", "key_Fs", "key_G", "key_Gs", "key_A", "key_As",
                                            "key_B", "key_C2", "key_down", "key_up", "key_accent", "key_slide", "key_pattern_clear", "key_function",
                                            "key_pitch_mode", "key_time_mode", "key_back", "key_tap"};
        const int index = part.substring(6).getIntValue();
        if (index < 0 || index >= V::vCount) return {-1, -1};
        if (index >= V::vFirstKey) return find(kKeys[index - V::vFirstKey]);
        switch (index)
        {
            case V::vTuning: return find("knob_tuning");
            case V::vCutoff: return find("knob_cutoff");
            case V::vResonance: return find("knob_resonance");
            case V::vEnvMod: return find("knob_envmod");
            case V::vDecay: return find("knob_decay");
            case V::vAccent: return find("knob_accent");
            case V::vVolume: return find("knob_volume");
            case V::vTempo: return find("knob_tempo");
            case V::vMode: return find("switch_mode");
            case V::vTrack: return find("switch_patt_group");
            case V::vRun: return find("key_run_stop");
            case V::vWaveform: return juce::Point<float>(35.5f, 4.0f) * HardwareView::kPxPerMm; // HardwareView::hitTest
            case V::vSync: return place("sync");
            case V::vUnit: return place("unit:next");
            case V::vFullCutoff: return trimTrackOf(panel, HardwareView::kPart).getCentre();
            case V::vTm1: case V::vTm2: return trimTrackOf(panel, index - V::vTm1).getCentre();
            default: return trimTrackOf(panel, 2 + index - V::vTm3).getCentre();
        }
    }
    int unmappedControls() const override
    {
        int n = 0;
        for (int i = 0; i < TB303Processor::vCount; ++i) n += place("value:" + juce::String(i)).x < 0;
        return n;
    }

private:
    juce::uint32 m_last = 0;
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Tb303>(); }
