/*
 * Tr707Adapter.cpp — upstream's TR-707 panel (machines/tr707/plugin/HardwareView.cpp and HardwareService.cpp) behind
 * LemusMachine.h.
 *
 * The functions between the two marks are upstream's machines/tr707/plugin/PluginProcessor.cpp (commit in
 * lemus-wasm/upstream/COMMIT), so names, ranges, texts and defaults are the plugin's own. Its knobs run 0 to 1; the table
 * (src/packages/lemus-tr707/machine.ts) has them 0 to 10 and its own order.
 */
#include "HardwareView.h"

#include "PanelScan.h"
#include "SystemFonts.h"
#include "Tr707SystemFonts.h"

#include <cmath>

// ── from upstream ──

namespace {
using Layout = juce::AudioProcessorValueTreeState::ParameterLayout;
using namespace tr707;

// A 0-1 control read on the 0-10 scale its travel stands for (the panel prints none), to two
// decimals; typed text the same way.
juce::String tenths(float v) { return juce::String(v * 10.0f, 2); }
float number(const juce::String &t) { return t.retainCharacters("0123456789.-").getFloatValue(); }

} // namespace

juce::String TR707Processor::levelId(int channel)
{
	static const char *ids[kChannelCount] = {"bd_level", "sd_level", "lt_level", "mt_level", "ht_level", "rim_level", "hcp_level", "hh_level", "crash_level", "ride_level"};
	return ids[juce::jlimit(0, kChannelCount - 1, channel)];
}

Layout TR707Processor::layout()
{
	Layout l;
	const auto attrs = juce::AudioParameterFloatAttributes()
	                       .withStringFromValueFunction([](float v, int) { return tenths(v); })
	                       .withValueFromStringFunction([](const juce::String &t) { return juce::jlimit(0.0f, 1.0f, number(t) / 10.0f); });
	const juce::NormalisableRange<float> unit(0.0f, 1.0f);
	// the panel's controls left to right: AC, the ten LEVEL sliders, VOLUME, TEMPO
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kAccentId, 1), "Accent", unit, 0.5f, attrs));
	static const char *names[kChannelCount] = {"BD Level", "SD Level", "LT Level", "MT Level", "HT Level", "RIM/COW Level", "HCP/TAMB Level", "HH Level", "Crash Level", "Ride Level"};
	for (int c = 0; c < kChannelCount; ++c)
		l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(levelId(c), 1), names[c], unit, 0.75f, attrs));
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kVolumeId, 1), "Volume", unit, 0.75f, attrs));
	// TEMPO in the BPM its oscillator clocks the sequencer at (TM-1 as the procedure leaves it; the
	// LCD shows the firmware's own reading, up to 1 % above), at 120 as the other drum machines
	l.add(std::make_unique<juce::AudioParameterFloat>(
		juce::ParameterID(kTempoId, 1), "Tempo", unit, float(tr707::Board::tempoPosition(120.0)),
		juce::AudioParameterFloatAttributes()
			.withStringFromValueFunction([](float v, int) { return juce::String(tr707::Board::tempoBpm(v), 1) + " BPM"; })
			.withValueFromStringFunction([](const juce::String &t) { return float(tr707::Board::tempoPosition(juce::jmax(1.0f, number(t)))); })));
	l.add(std::make_unique<juce::AudioParameterBool>(juce::ParameterID(kSyncId, 1), "Sync to Host", false));
	// SERVICE: the trimmers (their wipers' travel) and the RD63H114's resonator (PARTS), the unit's
	// own: not automatable
	const auto trim = juce::AudioParameterFloatAttributes()
	                      .withAutomatable(false)
	                      .withStringFromValueFunction([](float v, int) { return juce::String(v * 100.0f, 2) + " %"; })
	                      .withValueFromStringFunction([](const juce::String &t) { return juce::jlimit(0.0f, 1.0f, number(t) / 100.0f); });
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kTm1Id, 1), "TM-1 Tempo", unit, float(kTm1Default), trim));
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kTm2Id, 1), "TM-2 Accent Min", unit, float(kTm2Default), trim));
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kTm3Id, 1), "TM-3 Accent Max", unit, float(kTm3Default), trim));
	l.add(std::make_unique<juce::AudioParameterFloat>(
		juce::ParameterID(kResonatorId, 1), "X2 Resonator", juce::NormalisableRange<float>(float(kResonatorMin), float(kResonatorMax)), float(kResonatorDefault),
		juce::AudioParameterFloatAttributes()
			.withAutomatable(false)
			.withStringFromValueFunction([](float r, int) { return juce::String(1600.0 * double(r), 2) + " kHz"; })
			.withValueFromStringFunction([](const juce::String &t) { return juce::jlimit(float(kResonatorMin), float(kResonatorMax), number(t) / 1600.0f); })));
	return l;
}

// ── to here ──

namespace {
// The table's row of each of the plugin's parameters, in the order layout() makes them
using P = TR707Processor;
constexpr int kRows[] = {P::v_accent, P::v_bd_level, P::v_sd_level, P::v_lt_level, P::v_mt_level, P::v_ht_level, P::v_rim_level, P::v_hcp_level,
    P::v_hh_level, P::v_crash_level, P::v_ride_level, P::v_volume, P::v_tempo, P::v_sync, P::v_tm1, P::v_tm2, P::v_tm3, P::v_resonator};
constexpr int kPluginParams = int(std::size(kRows));
int paramOf(int row)
{
    for (int i = 0; i < kPluginParams; ++i)
        if (kRows[i] == row) return i;
    return -1;
}
bool isKnob(int row) { return row != P::v_sync && row != P::v_resonator; }
} // namespace

TR707Processor::TR707Processor() : m_params(*this, nullptr, "TR707", layout())
{
    jassert(getParameters().size() == kPluginParams);
    listenToParameters();
    m_readings[rSource] = 0x10;
}

void TR707Processor::parameterMoved(int index) { lemusValueChanged(kRows[index], value(kRows[index])); }

bool TR707Processor::romLoaded() const
{
    for (int i = 1; i < 5; ++i)
        if (reading(rRoms + i) == 0) return false;
    return true;
}

void TR707Processor::setKey(int key, bool down)
{
    if (m_keys[size_t(key)] == down) return;
    m_keys[size_t(key)] = down;
    lemusValueChanged(v_key_1 + key, down ? 1.0f : 0.0f);
}

void TR707Processor::setCartridge(bool in)
{
    m_cart = in;
    lemusValueChanged(v_cartridge, in ? 1.0f : 0.0f);
}

void TR707Processor::setFootswitch(bool down)
{
    m_foot = down;
    lemusValueChanged(v_foot, down ? 1.0f : 0.0f);
}

void TR707Processor::setPowered(bool on)
{
    m_power = on;
    lemusValueChanged(v_power, on ? 1.0f : 0.0f);
}

void TR707Processor::setCable(int channel, bool in)
{
    m_cables[size_t(channel)] = in;
    lemusValueChanged(v_plug_bd + channel, in ? 1.0f : 0.0f);
}

float TR707Processor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index >= v_key_1) return m_keys[size_t(index - v_key_1)] ? 1.0f : 0.0f;
    if (index >= v_plug_bd) return m_cables[size_t(index - v_plug_bd)] ? 1.0f : 0.0f;
    if (index == v_power) return m_power ? 1.0f : 0.0f;
    if (index == v_cartridge) return m_cart ? 1.0f : 0.0f;
    if (index == v_foot) return m_foot ? 1.0f : 0.0f;
    const float v = parameterValue(paramOf(index));
    return isKnob(index) ? v * 10.0f : v;
}

void TR707Processor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    const bool on = value >= 0.5f;
    if (index >= v_key_1) m_keys[size_t(index - v_key_1)] = on;
    else if (index >= v_plug_bd) m_cables[size_t(index - v_plug_bd)] = on;
    else if (index == v_power) m_power = on;
    else if (index == v_cartridge) m_cart = on;
    else if (index == v_foot) m_foot = on;
    else setParameterValue(paramOf(index), isKnob(index) ? value / 10.0f : value);
}

TR707Processor::Display TR707Processor::display() const
{
    Display d;
    d.cartIn = m_cart;
    d.keys = m_keys;
    d.footswitch = m_foot;
    d.lcdOn = m_rom && m_power && reading(rLcd) != 0;
    if (!m_rom || !m_power) return d;
    for (int i = 0; i < tr707::kLedCount; ++i) d.leds[size_t(i)] = (m_lamps >> i) & 1;
    d.cartLed = int(m_lamps >> 24) & 3;
    d.running = (m_lamps >> 26) & 1;
    d.syncSource = reading(rSource);
    d.syncing = reading(rSyncing) != 0;
    const auto bits = [this](int at, bool* out, int n) {
        for (int i = 0; i < n; ++i) out[i] = (reading(at) >> i) & 1;
    };
    for (int step = 0; step < 16; ++step) bits(rDots + step, d.lcd.dots[step], 10);
    bits(rTriangles, d.lcd.triangles, 10);
    bits(rTracks, d.lcd.track, 4);
    bits(rText, d.lcd.text, 7);
    for (int i = 0; i < 3; ++i) d.lcd.digits[i] = uint8_t(reading(rDigits + i));
    return d;
}

using tr707::HardwareView;
std::pair<int, int> lemusHoverOf(const HardwareView&);
template struct LemusHover<&HardwareView::m_hover, &HardwareView::m_hoverIndex>;

namespace {

struct Fonts : LemusSystemFonts
{
    Fonts()
    {
        add("Helvetica Neue", false, false, Tr707SystemFonts::NimbusSansRegular_ttf, Tr707SystemFonts::NimbusSansRegular_ttfSize);
        add("Helvetica Neue", true, false, Tr707SystemFonts::NimbusSansBold_ttf, Tr707SystemFonts::NimbusSansBold_ttfSize);
        add("Times New Roman", true, false, Tr707SystemFonts::NimbusRomanBold_ttf, Tr707SystemFonts::NimbusRomanBold_ttfSize);
        install();
    }
};

struct Tr707 : LemusMachine
{
    Fonts fonts; // before the view: it measures its legends when it is first drawn
    TR707Processor processor;
    HardwareView panel{processor};

    Tr707() { panel.setSize(HardwareView::kWidth, HardwareView::kHeight); }
    juce::Component& view() override { return panel; }
    int valueCount() const override { return P::vCount; }
    float value(int index) const override { return processor.value(index); }
    void setValue(int index, float value) override { processor.setFromPage(index, value); }
    void setLamps(int bits) override { processor.setLamps(bits); }
    void setLevel(int index, float value) override { processor.setReading(index, value); }
    void setRom(bool loaded) override { processor.setRom(loaded); }
    void idle() override // 30 times a second, as upstream's timer
    {
        const auto now = juce::Time::getMillisecondCounter();
        if (now - m_last < 30) return;
        m_last = now;
        panel.timerCallbackForTests();
    }

    // The kinds of HardwareView::Hit and the buttons of its bar, in their order
    enum { None, Key, Slider, Knob, Cartridge, Jack, Bar, Service, BoardTrim, Pan };
    enum { BarSync, BarRear, BarService };
    LemusPlaces places() const
    {
        auto& v = const_cast<HardwareView&>(panel); // the view has no question for it, only its hover
        const auto all = lemusPlaces(HardwareView::kWidth, HardwareView::kHeight, [&](juce::Point<float> at) {
            v.hoverForTests(at);
            return lemusHoverOf(v);
        });
        v.hoverForTests({-1, -1});
        return all;
    }
    // "value:<row of the table>", "service", "rear", "sync". The cables, the foot switch and POWER are where REAR shows them and
    // the trimmers and the resonator where SERVICE has them, once it is open.
    juce::Point<float> place(const juce::String& part) const override
    {
        return placeIn(places(), part);
    }
    juce::Point<float> placeIn(const LemusPlaces& all, const juce::String& part) const
    {
        const auto at = [&](int kind, int index) {
            const auto it = all.find({kind, index});
            return it == all.end() ? juce::Point<float>{-1, -1} : it->second;
        };
        if (part == "service") return at(Bar, BarService);
        if (part == "rear") return at(Bar, BarRear);
        if (part == "sync") return at(Bar, BarSync);
        if (!part.startsWith("value:")) return {-1, -1};
        const int row = part.substring(6).getIntValue();
        if (row < 0 || row >= P::vCount) return {-1, -1};
        if (row == P::v_sync) return at(Bar, BarSync);
        if (row >= P::v_key_1) return at(Key, panel.keyIndex(row - P::v_key_1));
        if (row >= P::v_plug_bd) return jack(all, tr707::kJackNames[row - P::v_plug_bd]);
        if (row == P::v_power) return jack(all, "POWER");
        if (row == P::v_foot) return jack(all, "START/STOP");
        if (row == P::v_cartridge) return at(Cartridge, -1);
        if (row >= P::v_tm1 && row <= P::v_resonator) return at(Service, row - P::v_tm1);
        if (row == P::v_tempo) return at(Knob, -1);
        return at(Slider, row - P::v_accent); // AC, the ten LEVELs, VOLUME
    }
    juce::Point<float> jack(const LemusPlaces& all, const juce::String& name) const
    {
        const auto centre = panel.jackCentreForTests(name);
        auto best = juce::Point<float>{-1, -1};
        for (const auto& [hit, where] : all)
            if (hit.first == Jack && (best.x < 0 || where.getDistanceFrom(centre) < best.getDistanceFrom(centre))) best = where;
        return best;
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
        v.showServiceForTests(true);
        look();
        v.showServiceForTests(false);
        return int(std::count(seen.begin(), seen.end(), false));
    }

private:
    juce::uint32 m_last = 0;
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Tr707>(); }
