/*
 * Tr909Adapter.cpp — upstream's TR-909 panel (machines/tr909/plugin/HardwareView.cpp and HardwareService.cpp) behind
 * LemusMachine.h.
 *
 * The functions between the two marks are upstream's machines/tr909/plugin/PluginProcessor.cpp (commit in
 * lemus-wasm/upstream/COMMIT), so names, ranges, texts and defaults are the plugin's own. Its knobs run 0 to 1; the table
 * (src/packages/lemus-tr909/machine.ts) has them 0 to 10 and its own order.
 */
#include "HardwareView.h"

#include "PanelScan.h"
#include "SystemFonts.h"
#include "Tr909SystemFonts.h"

#include <cmath>

using tr909::Machine;
using tr909::Voice;

// ── from upstream ──

namespace {
juce::String knobText(float v) { return juce::String(v * 10.0f, 2); }

} // namespace

const std::vector<TR909Processor::Knob> &TR909Processor::knobs()
{
	static const std::vector<Knob> k = {
		{"bd_tune", "BD Tune", 0.5f},       {"bd_level", "BD Level", 0.75f},     {"bd_attack", "BD Attack", 0.5f},
		{"bd_decay", "BD Decay", 0.5f},     {"sd_tune", "SD Tune", 0.5f},        {"sd_level", "SD Level", 0.75f},
		{"sd_tone", "SD Tone", 0.5f},       {"sd_snappy", "SD Snappy", 0.5f},    {"lt_tune", "LT Tune", 0.5f},
		{"lt_level", "LT Level", 0.75f},    {"lt_decay", "LT Decay", 0.5f},      {"mt_tune", "MT Tune", 0.5f},
		{"mt_level", "MT Level", 0.75f},    {"mt_decay", "MT Decay", 0.5f},      {"ht_tune", "HT Tune", 0.5f},
		{"ht_level", "HT Level", 0.75f},    {"ht_decay", "HT Decay", 0.5f},      {"rs_level", "RS Level", 0.75f},
		{"hc_level", "HC Level", 0.75f},    {"hh_level", "HH Level", 0.75f},     {"ch_decay", "CH Decay", 0.5f},
		{"oh_decay", "OH Decay", 0.5f},     {"cr_level", "Crash Level", 0.75f},  {"cr_tune", "Crash Tune", 0.5f},
		{"rd_level", "Ride Level", 0.75f},  {"rd_tune", "Ride Tune", 0.5f},      {"accent", "Total Accent", 0.5f},
		{"volume", "Master Volume", 0.7f},
	};
	return k;
}

double TR909Processor::tempoBpmOf(int value)
{
	// docs/firmware.md, "Sync": B = 32 + floor(225 v / 256), a 48 ppqn tick of floor(1099138 / B) us:
	// 36.4-290 BPM.
	const int b = 32 + 225 * std::clamp(value, 0, 255) / 256;
	return 60e6 / (48.0 * double(1099138 / b));
}

double TR909Processor::tempoBpm(double v)
{
	// The TEMPO pot (VR601, 50K(B)) across AN0's reference: the A/D code is linear in its rotation.
	// The firmware's value follows the code with a dead band (13FC): it starts at 128, and when the
	// code is two or more counts away it moves to a count short of it. After a power-on that is
	// the code + 1 below 127, the code - 1 above 129, and 128 between.
	const int code = int(std::lround(std::clamp(v, 0.0, 1.0) * 255.0));
	return tempoBpmOf(code <= 126 ? code + 1 : code >= 130 ? code - 1 : 128);
}

double TR909Processor::tempoRotation(double bpm)
{
	// the lowest rotation whose code plays at least `bpm`
	for (int code = 0; code < 256; ++code)
		if (tempoBpm(code / 255.0) >= bpm - 1e-9)
			return code / 255.0;
	return 1.0;
}

int TR909Processor::noteFor(Voice v)
{
	static const int notes[tr909::kVoices] = {36, 38, 43, 47, 50, 37, 39, 42, 49, 51};
	return v < Voice::Count ? notes[size_t(v)] : 36;
}

juce::AudioProcessorValueTreeState::ParameterLayout TR909Processor::createLayout()
{
	using namespace juce;
	auto number = [](const String &t) { return t.retainCharacters("-+.0123456789").getFloatValue(); };
	std::vector<std::unique_ptr<RangedAudioParameter>> p;
	for (const auto &k : knobs())
		p.push_back(std::make_unique<AudioParameterFloat>(
			ParameterID{k.id, 1}, k.name, NormalisableRange<float>(0.0f, 1.0f, 0.0f), k.def,
			AudioParameterFloatAttributes()
				.withStringFromValueFunction([](float v, int) { return knobText(v); })
				.withValueFromStringFunction([number](const String &t) { return jlimit(0.0f, 1.0f, number(t) / 10.0f); })));
	p.push_back(std::make_unique<AudioParameterFloat>(
		ParameterID{"tempo", 1}, "Tempo", NormalisableRange<float>(0.0f, 1.0f, 0.0f), float(tempoRotation(120.0)),
		AudioParameterFloatAttributes()
			.withStringFromValueFunction([](float v, int) { return String(tempoBpm(v), 1) + " BPM"; })
			.withValueFromStringFunction([number](const String &t) { return float(tempoRotation(number(t))); })));
	p.push_back(std::make_unique<AudioParameterBool>(ParameterID{"sync", 1}, "Sync to Host", false));
	// TM, the clap's trimmer on the voicing board (SERVICE): the travel of its wiper from the -15 V
	// end; by default the calibrated unit's trim, not the notes' 2 Vp-p (README, SERVICE)
	p.push_back(std::make_unique<AudioParameterFloat>(
		ParameterID{"tm", 1}, "Clap Trim (TM)", NormalisableRange<float>(0.0f, 1.0f, 0.0f), float(factoryTm()),
		AudioParameterFloatAttributes()
			.withStringFromValueFunction([](float v, int) { return String(v * 100.0f, 1) + " %"; })
			.withValueFromStringFunction([number](const String &t) { return jlimit(0.0f, 1.0f, number(t) / 100.0f); })));
	// BD pitch (SERVICE's PARTS, C14 R27): the pitch the kick settles on, as 909s differ in it (C14 and R27,
	// tr909::setBdPitch); by default the calibrated unit's. A property of the unit, as TM is: not
	// automatable.
	p.push_back(std::make_unique<AudioParameterFloat>(
		ParameterID{"bdpitch", 1}, "BD Pitch", NormalisableRange<float>(float(tr909::kBdPitchUnitHz), float(tr909::kBdPitchPrintedHz)),
		float(tr909::kBdPitchUnitHz),
		AudioParameterFloatAttributes()
			.withAutomatable(false)
			.withStringFromValueFunction([](float hz, int) { return String(hz, 1) + " Hz"; })
			.withValueFromStringFunction([number](const String &t) { return number(t); })));
	return {p.begin(), p.end()};
}

double TR909Processor::factoryTm()
{
	const auto cal = tr909::unitCalibration();
	const auto it = cal.parts.find("hc.tm");
	return it != cal.parts.end() ? it->second : 0.255;
}

// ── to here ──

namespace {
// The table's row of each of the plugin's parameters, in the order createLayout makes them
using P = TR909Processor;
constexpr int kRows[] = {
    P::v_bd_tune, P::v_bd_level, P::v_bd_attack, P::v_bd_decay, P::v_sd_tune, P::v_sd_level, P::v_sd_tone, P::v_sd_snappy,
    P::v_lt_tune, P::v_lt_level, P::v_lt_decay, P::v_mt_tune, P::v_mt_level, P::v_mt_decay, P::v_ht_tune, P::v_ht_level,
    P::v_ht_decay, P::v_rs_level, P::v_hc_level, P::v_hh_level, P::v_ch_decay, P::v_oh_decay, P::v_cr_level, P::v_cr_tune,
    P::v_rd_level, P::v_rd_tune, P::v_accent, P::v_volume, P::v_tempo, P::v_sync, P::v_tm, P::v_bdpitch};
constexpr int kPluginParams = int(std::size(kRows));
int paramOf(int row)
{
    for (int i = 0; i < kPluginParams; ++i)
        if (kRows[i] == row) return i;
    return -1;
}
bool isKnob(int row) { return row != P::v_sync && row != P::v_bdpitch; }
// Machine::Key has a place without a key; the table does not
int keyRow(int key) { return P::v_key_1 + key - (key > int(Machine::Key::Row2Bit2) ? 1 : 0); }
int keyOf(int row) { return row - P::v_key_1 + (row - P::v_key_1 >= int(Machine::Key::Row2Bit2) ? 1 : 0); }
constexpr const char* kKeyNames[] = {"Step1", "Step2", "Step3", "Step4", "Step5", "Step6", "Step7", "Step8", "Step9", "Step10", "Step11", "Step12",
    "Step13", "Step14", "Step15", "Step16", "Shift", "Scale", "", "InstSelect", "ShuffleFlam", "LastStep", "StopCont", "Start", "Clear", "Track1",
    "Track2", "Track3", "Track4", "Pattern1", "Pattern2", "Pattern3", "EnterAccent", "TapeSync", "Cycle", "AvailableMeas", "Fwd", "Back", "Tempo", "ExtInst"};
static_assert(std::size(kKeyNames) == size_t(Machine::Key::Count));

// The latches of each voice (upstream's voiceModeNote), and the accent codes of a plain step
constexpr int kDac[tr909::kVoices] = {1, 2, 3, 4, 5, 6, 6, 7, 8, 8};
constexpr int kTrigReg[tr909::kVoices] = {9, 9, 9, 9, 9, 10, 10, 10, 10, 10};
constexpr int kTrigBit[tr909::kVoices] = {1, 2, 3, 4, 5, 1, 6, 2, 4, 5};
constexpr uint8_t kPlainCode = 10, kClosed = 0x08;
// The worklet's strike lamps: BD SD LT MT HT RS HC CH OH Crash Ride
constexpr int kStrikes = 11, kRunningLamp = 11;
constexpr Voice kVoiceOf[kStrikes] = {Voice::BD, Voice::SD, Voice::LT, Voice::MT, Voice::HT, Voice::RS, Voice::HC, Voice::HH, Voice::HH, Voice::CR, Voice::RD};
} // namespace

TR909Processor::TR909Processor() : m_params(*this, nullptr, "TR909", createLayout())
{
    jassert(getParameters().size() == kPluginParams);
    listenToParameters();
    m_readings[rTempo] = -1;
    for (int i = 0; i < 3; ++i) m_readings[size_t(rDigits + i)] = 15;
}

void TR909Processor::parameterMoved(int index) { lemusValueChanged(kRows[index], value(kRows[index])); }

bool TR909Processor::sampleRomLoaded(Voice v) const
{
    return v == Voice::HH ? reading(rRoms + 1) > 0.5f : v == Voice::CR ? reading(rRoms + 2) > 0.5f : v == Voice::RD ? reading(rRoms + 3) > 0.5f : true;
}

void TR909Processor::setKey(Key key, bool down)
{
    if (m_keys[size_t(key)] == down) return;
    m_keys[size_t(key)] = down;
    lemusValueChanged(keyRow(int(key)), down ? 1.0f : 0.0f);
}

void TR909Processor::setPower(bool on)
{
    m_power = on;
    lemusValueChanged(v_power, on ? 1.0f : 0.0f);
}

void TR909Processor::setSerial(int serial)
{
    for (int i = 0; i < 3; ++i)
        if (serial >= tr909::kAgeSerial[i]) m_age = i;
    lemusValueChanged(v_age, float(m_age));
}

void TR909Processor::setCable(Voice v, bool in)
{
    m_cables[size_t(v)] = in;
    lemusValueChanged(v_plug_bd + int(v), in ? 1.0f : 0.0f);
}

// A strike from the panel (SERVICE plays the voice under test): the page plays it as a note
void TR909Processor::playNote(int note, int)
{
    lemusNoteChanged(note, true);
    lemusNoteChanged(note, false);
}

float TR909Processor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index >= v_key_1) return m_keys[size_t(keyOf(index))] ? 1.0f : 0.0f;
    if (index >= v_plug_bd && index <= v_plug_rd) return m_cables[size_t(index - v_plug_bd)] ? 1.0f : 0.0f;
    if (index == v_power) return m_power ? 1.0f : 0.0f;
    if (index == v_age) return float(m_age);
    const float v = parameterValue(paramOf(index));
    return isKnob(index) ? v * 10.0f : v;
}

void TR909Processor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    const bool on = value >= 0.5f;
    if (index >= v_key_1) m_keys[size_t(keyOf(index))] = on;
    else if (index >= v_plug_bd && index <= v_plug_rd) m_cables[size_t(index - v_plug_bd)] = on;
    else if (index == v_power) m_power = on;
    else if (index == v_age) m_age = juce::jlimit(0, 2, juce::roundToInt(value));
    // TM's default is the unit's own trim, exactly: the same float upstream's layout has
    else if (index == v_tm && std::abs(value / 10.0 - factoryTm()) < 1e-6) setParameterValue(paramOf(index), float(factoryTm()));
    else setParameterValue(paramOf(index), isKnob(index) ? value / 10.0f : value);
}

TR909Processor::Snapshot TR909Processor::snapshot() const
{
    Snapshot s;
    s.powered = m_power;
    if (!m_power) return s;
    for (size_t i = 0; i < s.leds.size(); ++i) s.leds[i] = reading(rLeds + int(i));
    for (size_t i = 0; i < 3; ++i) s.digits[i] = juce::roundToInt(reading(rDigits + int(i)));
    for (int i = 0; i < kStrikes; ++i)
        if ((m_lamps >> i) & 1) s.voices[size_t(kVoiceOf[i])] = 1;
    s.syncMode = juce::roundToInt(reading(rSyncMode));
    s.synced = reading(rBpm) > 0;
    s.running = (m_lamps >> kRunningLamp) & 1;
    s.tempo = m_rom ? juce::roundToInt(reading(rTempo)) : -1;
    return s;
}

void TR909Processor::setProbe(int channel, const juce::String& where)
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
        m_bench = std::make_unique<tr909::VoiceBoard>();
        m_probeWrite = 0;
    }
    if (!m_benchSettings.empty()) m_bench->setProbe(channel & 1, where.toStdString());
}

void TR909Processor::readProbe(int channel, float* dst, int n, uint32_t end) const
{
    const auto& ring = m_ring[size_t(juce::jlimit(0, 2, channel))];
    if (ring.empty()) return std::fill_n(dst, n, 0.0f), void();
    for (int i = 0; i < n; ++i) dst[i] = ring[(end - uint32_t(n) + uint32_t(i)) & (kProbeFrames - 1)];
}

// The board since the last frame, as upstream's processBlock and renderBoard run it for the scope. At most 8 ms of work a
// frame: on a slow computer the scope then runs slower than time, and the page stays smooth.
void TR909Processor::runBench()
{
    if (m_bench == nullptr) return;
    auto& b = *m_bench;
    std::vector<float> settings{float(m_age), raw("bdpitch")};
    for (const auto* p : getParameters()) settings.push_back(p->getValue());
    const bool first = m_benchSettings.empty();
    if (settings != m_benchSettings)
    {
        if (first || settings[0] != m_benchSettings[0] || settings[1] != m_benchSettings[1])
        {
            auto cal = tr909::unitCalibration();
            for (const auto& [k, v] : tr909::revisionParts(serial())) cal.parts[k] = v;
            tr909::setBdPitch(cal, raw("bdpitch"));
            b.setCalibration(cal);
        }
        m_benchSettings = settings;
        static double tr909::Controls::*const fields[] = {
            &tr909::Controls::bdTune,  &tr909::Controls::bdLevel,  &tr909::Controls::bdAttack, &tr909::Controls::bdDecay,
            &tr909::Controls::sdTune,  &tr909::Controls::sdLevel,  &tr909::Controls::sdTone,   &tr909::Controls::sdSnappy,
            &tr909::Controls::ltTune,  &tr909::Controls::ltLevel,  &tr909::Controls::ltDecay,  &tr909::Controls::mtTune,
            &tr909::Controls::mtLevel, &tr909::Controls::mtDecay,  &tr909::Controls::htTune,   &tr909::Controls::htLevel,
            &tr909::Controls::htDecay, &tr909::Controls::rsLevel,  &tr909::Controls::hcLevel,  &tr909::Controls::hhLevel,
            &tr909::Controls::chDecay, &tr909::Controls::ohDecay,  &tr909::Controls::crLevel,  &tr909::Controls::crTune,
            &tr909::Controls::rdLevel, &tr909::Controls::rdTune,   nullptr /* accent: the CPU's */, &tr909::Controls::volume,
        };
        tr909::Controls c;
        for (size_t k = 0; k < std::size(fields); ++k)
            if (fields[k] != nullptr) c.*fields[k] = raw(knobs()[k].id);
        const float tm = raw("tm");
        c.hcTm = tm == float(factoryTm()) ? -1.0 : double(tm);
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
    const uint32_t struck = m_struck & ((1u << kStrikes) - 1);
    m_struck = 0;
    if (!m_power) return;
    const auto trigger = [&](bool on) {
        for (int i = 0; i < kStrikes; ++i)
        {
            if (!((struck >> i) & 1)) continue;
            const int v = int(kVoiceOf[i]), reg = kTrigReg[v], bit = 1 << kTrigBit[v];
            if (on)
            {
                b.write(kDac[v], uint8_t(kPlainCode << 1));
                if (kVoiceOf[i] == Voice::HH) b.write(10, uint8_t((b.latch(10) & ~kClosed) | (i == 7 ? kClosed : 0)));
            }
            b.write(reg, uint8_t(on ? b.latch(reg) | bit : b.latch(reg) & ~bit));
        }
    };
    int pulse = struck != 0 ? int(0.002 * kBenchRate) : 0; // samples the triggers stay up
    if (pulse > 0) trigger(true);
    const int factor = b.factor();
    while (left > 0 && (pulse > 0 || juce::Time::getMillisecondCounterHiRes() - now < 8))
    {
        const int n = std::min(pulse > 0 ? std::min(pulse, 64) : 64, pulse > 0 ? 64 : left);
        float l[64], r[64];
        b.render(l, r, n);
        uint32_t lines = 0;
        for (int v = 0; v < tr909::kVoices; ++v)
            if (b.latch(kTrigReg[v]) >> kTrigBit[v] & 1) lines |= 1u << v;
        for (size_t c = 0; c < 3; ++c)
        {
            const float* node = c < 2 ? b.probeSamples(int(c)) : nullptr;
            for (int i = 0; i < n * factor; ++i)
                m_ring[c][(m_probeWrite + uint32_t(i)) & (kProbeFrames - 1)] = c == 2 ? float(lines) : node ? node[i] : 0.0f;
        }
        m_probeWrite += uint32_t(n * factor);
        left -= n;
        if (pulse > 0 && (pulse -= n) <= 0) trigger(false);
    }
}

using tr909::HardwareView;
std::pair<int, int> lemusHitOf(const HardwareView&, juce::Point<float>);
template struct LemusHitAt<&HardwareView::hitAt>;

namespace {

struct Fonts : LemusSystemFonts
{
    Fonts()
    {
        add("Helvetica Neue", false, false, Tr909SystemFonts::NimbusSansRegular_ttf, Tr909SystemFonts::NimbusSansRegular_ttfSize);
        add("Helvetica Neue", true, false, Tr909SystemFonts::NimbusSansBold_ttf, Tr909SystemFonts::NimbusSansBold_ttfSize);
        add("Times New Roman", true, false, Tr909SystemFonts::NimbusRomanBold_ttf, Tr909SystemFonts::NimbusRomanBold_ttfSize);
        install();
    }
};

struct Tr909 : LemusMachine
{
    Fonts fonts; // before the view: it measures its legends when it is first drawn
    TR909Processor processor;
    HardwareView panel{processor};

    Tr909() { panel.setSize(HardwareView::kWidth, HardwareView::kHeight); }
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
    enum { None, Knob, Key, BarSync, BarHelp, BarRear, Jack, Power, BarService, Board, Drawer, Serial, Trim, TrimButton, Scope, Part };
    LemusPlaces places() const
    {
        return lemusPlaces(HardwareView::kWidth, HardwareView::kHeight, [&](juce::Point<float> at) { return lemusHitOf(panel, at); });
    }
    // "value:<row of the table>", "service", "rear", "sync". The cables and POWER are where REAR shows them and the trimmer, the
    // pitch and the circuit where SERVICE has them, once it is open.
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
        if (row == P::v_age) return scan(Serial, processor.value(P::v_age) == 0 ? 2 : 0); // a circuit it is not
        if (row == P::v_tm) return scan(Trim, 0);
        if (row == P::v_bdpitch) return scan(Part);
        if (row >= P::v_plug_bd && row <= P::v_plug_rd) return scan(Jack, row - P::v_plug_bd);
        const auto& elements = HardwareView::elements();
        if (row >= P::v_key_1)
        {
            // The view numbers its keys in the order of the panel's elements (HardwareView's constructor)
            int index = 0;
            for (const auto& e : elements)
            {
                if (e.type != "key") continue;
                if (e.param == kKeyNames[keyOf(row)]) return scan(Key, index);
                ++index;
            }
            return {-1, -1};
        }
        const juce::String param = static_cast<juce::RangedAudioParameter*>(processor.getParameters()[paramOf(row)])->getParameterID();
        for (size_t i = 0; i < elements.size(); ++i)
            if (elements[i].param == param) return scan(Knob, int(i));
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

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Tr909>(); }
