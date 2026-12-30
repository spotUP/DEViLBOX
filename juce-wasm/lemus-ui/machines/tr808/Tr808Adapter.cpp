/*
 * Tr808Adapter.cpp — upstream's TR-808 panel (machines/tr808/plugin/HardwareView.cpp and HardwareService.cpp) behind
 * LemusMachine.h.
 *
 * The functions between the two marks are upstream's machines/tr808/plugin/PluginProcessor.cpp (commit in
 * lemus-wasm/upstream/COMMIT), so names, ranges, texts and defaults are the plugin's own. Its knobs run 0 to 1; the table
 * (src/packages/lemus-tr808/machine.ts) has them 0 to 10 and its own order.
 */
#include "HardwareView.h"

#include "PanelScan.h"
#include "SystemFonts.h"
#include "Tr808SystemFonts.h"

#include <cmath>

// ── from upstream ──

namespace {
juce::String knobText(float v) { return juce::String(v * 10.0f, 2); }

// The knobs: parameter id, name, the Controls field, and the default rotation. The LEVEL knobs
// start at their printed "standard" dot (+75 degrees: the service notes' "red mark"), the others
// at 12 o'clock.
struct KnobSpec {
	const char *id, *name;
	double tr808::Controls::*field;
	float def;
};
constexpr float kRedMark = 0.75f;
const KnobSpec kKnobs[] = {
	{"ac_level", "Accent Level", &tr808::Controls::accent, kRedMark},
	{"bd_level", "BD Level", &tr808::Controls::bdLevel, kRedMark},
	{"bd_tone", "BD Tone", &tr808::Controls::bdTone, 0.5f},
	{"bd_decay", "BD Decay", &tr808::Controls::bdDecay, 0.5f},
	{"sd_level", "SD Level", &tr808::Controls::sdLevel, kRedMark},
	{"sd_tone", "SD Tone", &tr808::Controls::sdTone, 0.5f},
	{"sd_snappy", "SD Snappy", &tr808::Controls::sdSnappy, 0.5f},
	{"lt_level", "LT/LC Level", &tr808::Controls::ltLevel, kRedMark},
	{"lt_tuning", "LT/LC Tuning", &tr808::Controls::ltTuning, 0.5f},
	{"mt_level", "MT/MC Level", &tr808::Controls::mtLevel, kRedMark},
	{"mt_tuning", "MT/MC Tuning", &tr808::Controls::mtTuning, 0.5f},
	{"ht_level", "HT/HC Level", &tr808::Controls::htLevel, kRedMark},
	{"ht_tuning", "HT/HC Tuning", &tr808::Controls::htTuning, 0.5f},
	{"rs_level", "RS/CL Level", &tr808::Controls::rsLevel, kRedMark},
	{"cp_level", "CP/MA Level", &tr808::Controls::cpLevel, kRedMark},
	{"cb_level", "CB Level", &tr808::Controls::cbLevel, kRedMark},
	{"cy_level", "CY Level", &tr808::Controls::cyLevel, kRedMark},
	{"cy_tone", "CY Tone", &tr808::Controls::cyTone, 0.5f},
	{"cy_decay", "CY Decay", &tr808::Controls::cyDecay, 0.5f},
	{"oh_level", "OH Level", &tr808::Controls::ohLevel, kRedMark},
	{"oh_decay", "OH Decay", &tr808::Controls::ohDecay, 0.5f},
	{"ch_level", "CH Level", &tr808::Controls::chLevel, kRedMark},
	{"volume", "Master Volume", &tr808::Controls::volume, 0.7f},
};

// The unit's trims: each trimmer's rotation, the value it sets there and whether that is the unit's
// own (not at the end of a travel that can't reach it), from its calibration. TM2's own is its mid
// travel, where TempoClock::bpm sets the 8.33 ms.
struct UnitTrims {
	std::array<double, tr808::kTrimmers> rotation{}, value{};
	std::array<bool, tr808::kTrimmers> exact{};
};
UnitTrims unitTrims(const tr808::TrimParts &parts)
{
	using tr808::Trimmer;
	const auto cal = tr808::unitCalibration();
	const double targets[tr808::kTrimmers] = {tr808::Machine::kIrqSeconds, tr808::trimmerValue(Trimmer::TempoClock, 0.5, parts), cal.cpOffset,
	                                          cal.noiseRms, cal.cbHz1, cal.cbHz2};
	UnitTrims u;
	for (int i = 0; i < tr808::kTrimmers; ++i) {
		const double r = i == int(Trimmer::TempoClock) ? 0.5 : tr808::trimmerRotation(Trimmer(i), targets[i], parts);
		u.rotation[size_t(i)] = r;
		u.exact[size_t(i)] = i == int(Trimmer::CpOffset) || (r > 0 && r < 1);
		u.value[size_t(i)] = u.exact[size_t(i)] ? targets[i] : tr808::trimmerValue(Trimmer(i), r, parts);
	}
	return u;
}

// The TEMPO rotation that gives 120 BPM with FINE at 12 o'clock.
float defaultTempo()
{
	double lo = 0, hi = 1;
	for (int k = 0; k < 60; ++k) {
		const double mid = (lo + hi) / 2;
		(tr808::TempoClock::bpm(mid, 0.5) < 120 ? lo : hi) = mid;
	}
	return float((lo + hi) / 2);
}
} // namespace

juce::AudioProcessorValueTreeState::ParameterLayout TR808Processor::createLayout()
{
	using namespace juce;
	auto number = [](const String &t) { return t.retainCharacters("-+.0123456789").getFloatValue(); };
	std::vector<std::unique_ptr<RangedAudioParameter>> p;
	// knobs whose readout is the printed 0-10: typed text sets the rotation it reads as
	auto knob = [number] {
		return AudioParameterFloatAttributes()
			.withStringFromValueFunction([](float v, int) { return knobText(v); })
			.withValueFromStringFunction([number](const String &t) { return jlimit(0.0f, 1.0f, number(t) / 10.0f); });
	};
	for (const auto &k : kKnobs)
		p.push_back(std::make_unique<AudioParameterFloat>(ParameterID{k.id, 1}, k.name, NormalisableRange<float>(0.0f, 1.0f, 0.0f), k.def, knob()));
	p.push_back(std::make_unique<AudioParameterFloat>(ParameterID{"tempo", 1}, "Tempo", NormalisableRange<float>(0.0f, 1.0f, 0.0f), defaultTempo(), knob()));
	p.push_back(std::make_unique<AudioParameterFloat>(ParameterID{"fine", 1}, "Fine", NormalisableRange<float>(0.0f, 1.0f, 0.0f), 0.5f, knob()));
	auto choice = [&](const char *id, const char *name, StringArray items, int def) {
		p.push_back(std::make_unique<AudioParameterChoice>(ParameterID{id, 1}, name, items, def));
	};
	choice(kModeId, "Mode", {"Pattern Clear", "1st Part", "2nd Part", "Manual Play", "Play", "Compose"}, 3);
	choice(kInstrumentId, "Instrument / Rhythm Track",
	       {"1 AC", "2 BD", "3 SD", "4 LT", "5 MT", "6 HT", "7 RS", "8 CP", "9 CB", "10 CY", "11 OH", "12 CH"}, 0);
	choice("autofill", "Auto Fill In", {"Manual", "16", "12", "8", "4", "2"}, 0);
	choice("variation", "Basic Variation", {"A", "AB", "B"}, 0);
	choice("ifvariation", "I/F Variation", {"A", "B"}, 0);
	choice("prescale", "Pre-Scale", {"1", "2", "3", "4"}, 2);
	auto toggle = [&](const char *id, const char *name) { p.push_back(std::make_unique<AudioParameterBool>(ParameterID{id, 1}, name, false)); };
	toggle("lc", "Low Conga");
	toggle("mc", "Mid Conga");
	toggle("hc", "Hi Conga");
	toggle("cl", "Claves");
	toggle("ma", "Maracas");
	toggle("sync", "Sync to Host");
	// The service trimmers (SERVICE), their rotations: by default the fitted unit's trims
	static const char *const trimNames[tr808::kTrimmers] = {"TM1 INT Clock (main)", "TM2 Tempo Clock (main)", "TM3 C.P. Offset (main)",
	                                                        "TM4 W.N. Level (main)", "TM1 Cowbell Freq.1 (voicing)", "TM2 Cowbell Freq.2 (voicing)"};
	const auto fitted = unitTrims(tr808::TrimParts{});
	for (int i = 0; i < tr808::kTrimmers; ++i)
		p.push_back(std::make_unique<AudioParameterFloat>(
			ParameterID{kTrimIds[i], 1}, trimNames[i], NormalisableRange<float>(0.0f, 1.0f, 0.0f), float(fitted.rotation[size_t(i)]),
			AudioParameterFloatAttributes()
				.withStringFromValueFunction([](float v, int) { return String(v * 100.0f, 1) + " %"; })
				.withValueFromStringFunction([number](const String &t) { return jlimit(0.0f, 1.0f, number(t) / 100.0f); })));
	// BD DECAY MAX (SERVICE, Parts: VR6): the kick's time to a tenth at full DECAY, as units differ in it (DECAY's
	// pot VR6, tr808::bdDecayPot): by default the printed pot's, the service notes' 0.80 s. A part of
	// the unit, as the trimmers are: not automatable.
	p.push_back(std::make_unique<AudioParameterFloat>(
		ParameterID{"bddecaymax", 1}, "BD Decay Max", NormalisableRange<float>(float(tr808::kBdDecayPrintedS), float(tr808::kBdDecayFittedS)),
		float(tr808::kBdDecayPrintedS),
		AudioParameterFloatAttributes()
			.withAutomatable(false)
			.withStringFromValueFunction([](float s, int) { return String(s, 2) + " s"; })
			.withValueFromStringFunction([number](const String &t) { return number(t); })));
	return {p.begin(), p.end()};
}

// ── to here ──

namespace {
// The table's row of each of the plugin's parameters, in the order createLayout makes them
using P = TR808Processor;
constexpr int kRows[] = {
    P::v_ac_level, P::v_bd_level, P::v_bd_tone, P::v_bd_decay, P::v_sd_level, P::v_sd_tone, P::v_sd_snappy, P::v_lt_level, P::v_lt_tuning,
    P::v_mt_level, P::v_mt_tuning, P::v_ht_level, P::v_ht_tuning, P::v_rs_level, P::v_cp_level, P::v_cb_level, P::v_cy_level, P::v_cy_tone,
    P::v_cy_decay, P::v_oh_level, P::v_oh_decay, P::v_ch_level, P::v_volume, P::v_tempo, P::v_fine, P::v_mode, P::v_instrument, P::v_autofill,
    P::v_variation, P::v_ifvariation, P::v_prescale, P::v_lc, P::v_mc, P::v_hc, P::v_cl, P::v_ma, P::v_sync, P::v_tm_int, P::v_tm_tempo,
    P::v_tm_cp, P::v_tm_noise, P::v_tm_cb1, P::v_tm_cb2, P::v_bddecaymax};
constexpr int kPluginParams = int(std::size(kRows));
int paramOf(int row)
{
    for (int i = 0; i < kPluginParams; ++i)
        if (kRows[i] == row) return i;
    return -1;
}
bool isKnob(int row)
{
    return row <= P::v_volume || (row >= P::v_tm_cp && row <= P::v_tm_cb2) || row == P::v_tempo || row == P::v_fine || row == P::v_tm_int
        || row == P::v_tm_tempo;
}
// Upstream's Key of the table's keys: the steps and CLEAR, then TAP; START/STOP is the row `run`
int keyRow(int key) { return key == P::Tap ? P::v_key_tap : P::v_key_1 + key; }
} // namespace

TR808Processor::TR808Processor() : m_params(*this, nullptr, "TR808", createLayout())
{
    jassert(getParameters().size() == kPluginParams);
    listenToParameters();
}

void TR808Processor::parameterMoved(int index) { lemusValueChanged(kRows[index], value(kRows[index])); }

void TR808Processor::setKey(int key, bool down)
{
    if (key == StartStop)
    {
        if (!down) return;
        m_run = !m_run;
        lemusValueChanged(v_run, m_run ? 1.0f : 0.0f);
        return;
    }
    if (m_keys[size_t(key)] == down) return;
    m_keys[size_t(key)] = down;
    lemusValueChanged(keyRow(key), down ? 1.0f : 0.0f);
}

void TR808Processor::setPower(bool on)
{
    m_power = on;
    lemusValueChanged(v_power, on ? 1.0f : 0.0f);
}

void TR808Processor::setCable(tr808::Voice v, bool in)
{
    m_cables[size_t(v)] = in;
    lemusValueChanged(v_plug_bd + int(v), in ? 1.0f : 0.0f);
}

// A strike from the panel (SERVICE plays the clap): the page plays it as a note
void TR808Processor::playNote(int note, int)
{
    lemusNoteChanged(note, true);
    lemusNoteChanged(note, false);
}

float TR808Processor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index == v_key_tap) return m_keys[Tap] ? 1.0f : 0.0f;
    if (index >= v_key_1) return m_keys[size_t(index - v_key_1)] ? 1.0f : 0.0f;
    if (index >= v_plug_bd && index <= v_plug_ch) return m_cables[size_t(index - v_plug_bd)] ? 1.0f : 0.0f;
    if (index == v_run) return m_run ? 1.0f : 0.0f;
    if (index == v_power) return m_power ? 1.0f : 0.0f;
    if (index == v_revision) return m_late ? 1.0f : 0.0f;
    const float v = parameterValue(paramOf(index));
    return isKnob(index) ? v * 10.0f : v;
}

void TR808Processor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    const bool on = value >= 0.5f;
    if (index == v_key_tap) m_keys[Tap] = on;
    else if (index >= v_key_1) m_keys[size_t(index - v_key_1)] = on;
    else if (index >= v_plug_bd && index <= v_plug_ch) m_cables[size_t(index - v_plug_bd)] = on;
    else if (index == v_run) m_run = on;
    else if (index == v_power) m_power = on;
    else if (index == v_revision) m_late = on;
    else setParameterValue(paramOf(index), isKnob(index) ? value / 10.0f : value);
}

double TR808Processor::unitTrim(int i) const
{
    return unitTrims(tr808::TrimParts::forSerial(serial())).rotation[size_t(juce::jlimit(0, tr808::kTrimmers - 1, i))];
}

double TR808Processor::trimValue(int i, float rotation) const
{
    const auto parts = tr808::TrimParts::forSerial(serial());
    const auto u = unitTrims(parts);
    if (std::abs(double(rotation) - u.rotation[size_t(i)]) < 1e-6 && u.exact[size_t(i)]) return u.value[size_t(i)];
    return tr808::trimmerValue(tr808::Trimmer(i), rotation, parts);
}

// PluginProcessor.cpp trimReading; what TP4 reads of the noise needs a board that ran, which is only there with a probe
double TR808Processor::trimReading(int i, double rotation) const
{
    const double v = trimValue(i, float(rotation));
    switch (tr808::Trimmer(i))
    {
        case tr808::Trimmer::IntClock:
        case tr808::Trimmer::TempoClock: return v * 1000;
        case tr808::Trimmer::CpOffset: return v;
        case tr808::Trimmer::Noise: return v * (m_bench != nullptr ? m_bench->tp4PerNoiseRms() : 1.0) * 1000;
        case tr808::Trimmer::Cowbell1:
        case tr808::Trimmer::Cowbell2: return 1000 / v;
    }
    return 0;
}

void TR808Processor::setUnit(int, bool late, bool retrim)
{
    m_late = late;
    lemusValueChanged(v_revision, late ? 1.0f : 0.0f);
    if (!retrim) return;
    for (int i = 0; i < tr808::kTrimmers; ++i)
    {
        auto* p = m_params.getParameter(kTrimIds[i]);
        p->beginChangeGesture();
        p->setValueNotifyingHost(float(unitTrim(i)));
        p->endChangeGesture();
    }
}

TR808Processor::Snapshot TR808Processor::snapshot() const
{
    Snapshot s;
    s.power = m_power;
    s.synced = m_bpm > 0;
    s.running = (m_run || s.synced) && m_power;
    const float tm2 = raw("tm_tempo");
    s.bpm = s.synced ? double(m_bpm)
          : std::abs(tm2 - 0.5f) < 1e-6f ? tr808::TempoClock::bpm(raw("tempo"), raw("fine")) : tr808::TempoClock::bpm(raw("tempo"), raw("fine"), tm2);
    if (!m_power) return s;
    for (size_t i = 0; i < 16; ++i) s.steps[i] = (m_lamps >> i) & 1 ? 1.0f : 0.0f;
    for (size_t i = 0; i < s.leds.size(); ++i) s.leds[i] = (m_lamps >> (16 + i)) & 1 ? 1.0f : 0.0f;
    for (size_t v = 0; v < s.voices.size(); ++v) s.voices[v] = (uint32_t(m_lamps) >> (21 + v)) & 1 ? 1.0f : 0.0f;
    return s;
}

// PluginProcessor.cpp calibration()
tr808::Calibration TR808Processor::calibration() const
{
    auto cal = tr808::unitCalibration();
    for (const auto& [k, v] : tr808::revisionParts(serial())) cal.parts[k] = v;
    cal.lateSnare = cal.lateClap = m_late;
    cal.cpOffset = trimValue(int(tr808::Trimmer::CpOffset), raw("tm_cp"));
    cal.noiseRms = trimValue(int(tr808::Trimmer::Noise), raw("tm_noise"));
    cal.cbHz1 = trimValue(int(tr808::Trimmer::Cowbell1), raw("tm_cb1"));
    cal.cbHz2 = trimValue(int(tr808::Trimmer::Cowbell2), raw("tm_cb2"));
    cal.parts["bd.p6"] = tr808::bdDecayPot(raw("bddecaymax"));
    return cal;
}

void TR808Processor::setProbe(int channel, const juce::String& where)
{
    m_probe[size_t(channel & 1)] = where;
    if (m_probe[0].isEmpty() && m_probe[1].isEmpty())
    {
        m_bench = nullptr;
        m_benchSettings.clear();
        return;
    }
    if (m_bench == nullptr)
    {
        for (auto& r : m_ring) r.assign(size_t(kProbeFrames), 0.0f);
        m_bench = std::make_unique<tr808::VoiceBoard>();
        m_probeWrite = 0;
    }
    if (!m_benchSettings.empty()) m_bench->setProbe(channel & 1, where == "tp2" || where == "tp3" ? std::string() : where.toStdString());
}

void TR808Processor::readProbe(int channel, float* dst, int n, uint32_t end) const
{
    const auto& ring = m_ring[size_t(juce::jlimit(0, 2, channel))];
    if (ring.empty()) return std::fill_n(dst, n, 0.0f), void();
    for (int i = 0; i < n; ++i) dst[i] = ring[(end - uint32_t(n) + uint32_t(i)) & (kProbeFrames - 1)];
}

// The board since the last frame, as upstream's processBlock and renderBoard run it for the scope. At most 8 ms of work a
// frame: on a slow computer the scope then runs slower than time, and the page stays smooth.
void TR808Processor::runBench()
{
    if (m_bench == nullptr) return;
    auto& b = *m_bench;
    std::vector<float> settings{m_late ? 1.0f : 0.0f};
    for (const auto* p : getParameters()) settings.push_back(p->getValue());
    const bool first = m_benchSettings.empty();
    if (settings != m_benchSettings)
    {
        if (first || settings[0] != m_benchSettings[0]) b.setCalibration(calibration());
        else
        {
            b.setTrims(trimValue(4, raw("tm_cb1")), trimValue(5, raw("tm_cb2")), trimValue(3, raw("tm_noise")), trimValue(2, raw("tm_cp")));
            b.setBdDecayPot(tr808::bdDecayPot(raw("bddecaymax")));
        }
        m_benchSettings = settings;
        tr808::Controls c;
        for (const auto& k : kKnobs) c.*(k.field) = raw(k.id);
        c.lc = raw("lc") > 0.5f; c.mc = raw("mc") > 0.5f; c.hc = raw("hc") > 0.5f; c.cl = raw("cl") > 0.5f; c.ma = raw("ma") > 0.5f;
        b.setControls(c);
    }
    const double now = juce::Time::getMillisecondCounterHiRes();
    if (first)
    {
        b.prepare(kBenchRate);
        for (int c = 0; c < 2; ++c) setProbe(c, m_probe[size_t(c)]);
        m_benchLast = now;
        return;
    }
    int left = int(juce::jlimit(0.0, 50.0, now - m_benchLast) / 1000 * kBenchRate);
    m_benchLast = now;
    const uint16_t strike = uint16_t((m_struck >> 21) & 0x7ff);
    m_struck = 0;
    if (!m_power) return;
    bool pulse = strike != 0;
    if (pulse) b.setLines(true, strike);
    const double irq = trimValue(0, raw("tm_int")), low = tr808::intClockLow(raw("tm_int"), tr808::TrimParts::forSerial(serial())), bpm = snapshot().bpm;
    const int factor = b.factor();
    while (left > 0 && juce::Time::getMillisecondCounterHiRes() - now < 8)
    {
        const int n = std::min(pulse ? 58 : 64, left);
        float out[64], tp[2][64];
        for (int i = 0; i < n; ++i)
        {
            m_intAcc += 1 / kBenchRate;
            if (m_intAcc >= irq) m_intAcc -= irq;
            tp[0][i] = m_intAcc >= low ? 5.0f : 0.0f;
            tp[1][i] = m_clock.advance(1 / kBenchRate, bpm, m_run) ? 5.0f : 0.0f;
        }
        b.render(out, n);
        const uint16_t* gates = b.gateSamples();
        for (size_t c = 0; c < 2; ++c)
        {
            const float* node = b.probeSamples(int(c));
            const float* cpu = m_probe[c] == "tp2" ? tp[0] : m_probe[c] == "tp3" ? tp[1] : nullptr;
            for (int i = 0; i < n * factor; ++i)
                m_ring[c][(m_probeWrite + uint32_t(i)) & (kProbeFrames - 1)] = cpu ? cpu[i / factor] : node ? node[i] : 0.0f;
        }
        for (int i = 0; i < n * factor; ++i) m_ring[2][(m_probeWrite + uint32_t(i)) & (kProbeFrames - 1)] = gates ? float(gates[i]) : 0.0f;
        m_probeWrite += uint32_t(n * factor);
        left -= n;
        if (pulse) b.setLines(false, 0);
        pulse = false;
    }
}

using tr808::HardwareView;
std::pair<int, int> lemusHitOf(const HardwareView&, juce::Point<float>);
template struct LemusHitAt<&HardwareView::hitAt>;

namespace {

struct Fonts : LemusSystemFonts
{
    Fonts()
    {
        add("Helvetica Neue", false, false, Tr808SystemFonts::NimbusSansRegular_ttf, Tr808SystemFonts::NimbusSansRegular_ttfSize);
        add("Helvetica Neue", true, false, Tr808SystemFonts::NimbusSansBold_ttf, Tr808SystemFonts::NimbusSansBold_ttfSize);
        install();
    }
};

struct Tr808 : LemusMachine
{
    Fonts fonts; // before the view: it measures its legends when it is first drawn
    TR808Processor processor;
    HardwareView panel{processor};

    Tr808() { panel.setSize(HardwareView::kWidth, HardwareView::kHeight); }
    juce::Component& view() override { return panel; }
    int valueCount() const override { return P::vCount; }
    float value(int index) const override { return processor.value(index); }
    void setValue(int index, float value) override { processor.setFromPage(index, value); }
    void setLamps(int bits) override { processor.setLamps(bits); }
    void setLevel(int index, float value) override { processor.setReading(index, value); }
    void setRom(bool loaded) override { processor.setRom(loaded); }
    void idle() override // the view's timer is a private base ([expr.cast]); 30 times a second, as upstream
    {
        processor.runBench();
        const auto now = juce::Time::getMillisecondCounter();
        if (now - m_last < 30) return;
        m_last = now;
        ((juce::Timer&) panel).timerCallback();
    }

    // The kinds of HardwareView::HitKind, in its order
    enum { None, Knob, Switch, Slide, Lever, Key, Power, BarSync, BarHelp, BarRear, Jack, BarService, Board, Drawer, Serial, Trim, Trimmer, TrimButton, Part, Scope };
    LemusPlaces places() const
    {
        return lemusPlaces(HardwareView::kWidth, HardwareView::kHeight, [&](juce::Point<float> at) { return lemusHitOf(panel, at); });
    }
    static int elementOf(const juce::String& param)
    {
        const auto& all = HardwareView::elements();
        for (size_t i = 0; i < all.size(); ++i)
            if (all[i].param == param) return int(i);
        return -1;
    }
    // "value:<row of the table>", "service", "rear", "sync". The cables are where REAR shows them and the trimmers where SERVICE has
    // them, once it is open.
    juce::Point<float> place(const juce::String& part) const override { return placeIn(places(), part); }
    juce::Point<float> placeIn(const LemusPlaces& all, const juce::String& part) const
    {
        const auto scan = [&](int kind, int index = -1) {
            for (const auto& [hit, at] : all)
                if (hit.first == kind && (index < 0 || hit.second == index)) return at;
            return juce::Point<float>{-1, -1};
        };
        if (part == "service") return scan(BarService);
        if (part == "rear") return scan(BarRear);
        if (part == "sync") return scan(BarSync);
        if (!part.startsWith("value:")) return {-1, -1};
        const int row = part.substring(6).getIntValue();
        if (row < 0 || row >= P::vCount) return {-1, -1};
        if (row == P::v_sync) return scan(BarSync);
        if (row == P::v_power) return scan(Power);
        if (row == P::v_revision) return scan(Serial, processor.portionChanged() ? 0 : 1); // the circuit it is not
        if (row == P::v_bddecaymax) return scan(Part);
        if (row >= P::v_plug_bd && row <= P::v_plug_ch) return scan(Jack, row - P::v_plug_bd);
        for (int i = 0; i < tr808::kTrimmers; ++i)
            if (row == kRows[paramOf(P::v_tm_int) + i]) return scan(Trim, i);
        const juce::String param = row == P::v_run ? "start" : row == P::v_key_tap ? "tap" : row == P::v_key_clear ? "clear"
            : row >= P::v_key_1 ? "step" + juce::String(row - P::v_key_1 + 1)
            : row >= P::v_lc && row <= P::v_ma ? juce::String(kSwitches[row - P::v_lc])
            : static_cast<juce::RangedAudioParameter*>(processor.getParameters()[paramOf(row)])->getParameterID();
        const int element = elementOf(param);
        if (element < 0) return {-1, -1};
        for (const int kind : {Knob, Switch, Slide, Lever, Key})
            if (const auto at = scan(kind, element); at.x >= 0) return at;
        return {-1, -1};
    }
    static constexpr const char* kSwitches[] = {"lc_switch", "mc_switch", "hc_switch", "cl_switch", "ma_switch"};
    int unmappedControls() const override
    {
        auto& v = const_cast<HardwareView&>(panel);
        std::vector<bool> seen(size_t(P::vCount), false);
        const auto look = [&] {
            const auto all = places();
            for (int i = 0; i < P::vCount; ++i) seen[size_t(i)] = seen[size_t(i)] || placeIn(all, "value:" + juce::String(i)).x >= 0;
        };
        look();
        v.showRear(true);
        look();
        v.showRear(false);
        v.showService(true);
        look();
        v.showService(false);
        return int(std::count(seen.begin(), seen.end(), false));
    }

private:
    juce::uint32 m_last = 0;
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Tr808>(); }
