/*
 * R100Adapter.cpp — upstream's R-100 panel (machines/r100/plugin/Hardware*.cpp) behind LemusMachine.h.
 *
 * The function between the two marks is upstream's machines/r100/plugin/PluginProcessor.cpp (commit in
 * lemus-wasm/upstream/COMMIT), so names, ranges and texts are the plugin's own; the table
 * (src/packages/lemus-r100/machine.ts) has the same units.
 */
#include "HardwareView.h"

#include "R100Panel.h"

#include <algorithm>

// ── from upstream ──

juce::AudioProcessorValueTreeState::ParameterLayout R100Processor::layout()
{
	juce::AudioProcessorValueTreeState::ParameterLayout l;
	const auto attrs = juce::AudioParameterFloatAttributes().withStringFromValueFunction([](float v, int) { return juce::String(v, 2); });
	// the two knobs, on a 0-10 scale (the panel prints none)
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kVolumeId, 1), "Stereo Volume", juce::NormalisableRange<float>(0.0f, 10.0f), 10.0f, attrs));
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kMetronomeId, 1), "Metronome Volume", juce::NormalisableRange<float>(0.0f, 10.0f), 5.0f, attrs));
	l.add(std::make_unique<juce::AudioParameterBool>(juce::ParameterID(kSyncId, 1), "Sync", false));
	l.add(std::make_unique<juce::AudioParameterChoice>(juce::ParameterID(kKitId, 1), "Kit", juce::StringArray{"Stock", "Electronic", "Jazz/Fusion"}, 0));
	return l;
}

// ── to here ──

namespace {
using P = R100Processor;
using namespace r100;

// The table's row of each of the plugin's parameters, in the order layout() makes them
constexpr int kRows[] = {P::v_volume, P::v_metronome, P::v_sync, P::v_kit};
int paramOf(int row) { return int(std::find(std::begin(kRows), std::end(kRows), row) - std::begin(kRows)); }

// The key matrix place of each key row (lemus-wasm/src/machines/r100.cpp)
constexpr int kKeyOf[P::kPanelKeys] = {kGroup, kMulti, kInst, kErase, kCmd1Up, kCmd1Down, kCmd2Up, kCmd2Down, kCmd3Up, kCmd3Down, kCmd4Up, kCmd4Down,
    kCmd5Up, kCmd5Down, kCmd6Up, kCmd6Down, kCmd7Up, kCmd7Down, kCmd8Up, kCmd8Down, kNum7, kNum8, kNum9, kNum4, kNum5, kNum6, kNum1, kNum2, kNum3,
    kDec, kNum0, kInc, kTempo, kTiming, kTap, kStart, kStop};
int rowOfKey(int key) { return int(std::find(std::begin(kKeyOf), std::end(kKeyOf), key) - std::begin(kKeyOf)); }
// The contact of a pad that the view reads (Board::pad)
size_t contactOf(int pad) { return size_t(pad < 4 ? kPadBd + pad : kPadLoTom + pad - 4); }
} // namespace

R100Processor::R100Processor() : m_params(*this, nullptr, "r100", layout())
{
    jassert(getParameters().size() == int(std::size(kRows)));
    listenToParameters();
}

void R100Processor::parameterMoved(int index) { lemusValueChanged(kRows[index], value(kRows[index])); }

// The program's two halves, the sounds and the characters; the rest are extras
bool R100Processor::romLoaded() const { return std::all_of(m_roms.begin(), m_roms.begin() + 4, [](bool there) { return there; }); }

void R100Processor::setPowered(bool on)
{
    m_power = on;
    lemusValueChanged(v_power, on ? 1.0f : 0.0f);
}

void R100Processor::setMetronomeCable(bool in)
{
    m_cable = in;
    lemusValueChanged(v_cable, in ? 1.0f : 0.0f);
}

void R100Processor::setKey(int key, bool down, float)
{
    const bool pad = key >= kPadBase;
    bool& now = m_display.keys[pad ? contactOf(key - kPadBase) : size_t(key)];
    if (now == down) return;
    now = down;
    lemusValueChanged(pad ? v_pad_bd + key - kPadBase : v_key_group + rowOfKey(key), down ? 1.0f : 0.0f);
}

float R100Processor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index >= v_pad_bd) return m_display.keys[contactOf(index - v_pad_bd)] ? 1.0f : 0.0f;
    if (index >= v_key_group) return m_display.keys[size_t(kKeyOf[index - v_key_group])] ? 1.0f : 0.0f;
    if (index == v_cable) return m_cable ? 1.0f : 0.0f;
    if (index == v_power) return m_power ? 1.0f : 0.0f;
    return parameterValue(paramOf(index));
}

void R100Processor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    const bool on = value >= 0.5f;
    if (index >= v_pad_bd) m_display.keys[contactOf(index - v_pad_bd)] = on;
    else if (index >= v_key_group) m_display.keys[size_t(kKeyOf[index - v_key_group])] = on;
    else if (index == v_cable) m_cable = on;
    else if (index == v_power) m_power = on;
    else setParameterValue(paramOf(index), value);
}

void R100Processor::setLamps(int bits) // lemus_lamps
{
    m_display.ports[1] = uint8_t(bits);
    m_display.ports[2] = uint8_t(bits >> 8);
    m_display.ports[4] = uint8_t(bits >> 16);
}

void R100Processor::setReading(int index, float value)
{
    if (index >= rRoms && index < rDisplay) m_roms[size_t(index - rRoms)] = value >= 0.5f;
    if (index == rDisplay) m_display.on = value >= 0.5f;
    if (index <= rDisplay || index >= rEnd) return;
    // lemus-wasm/src/lcd_dots.h: rows 0-3 of a character, then 4-7, five bits a row
    const int at = index - rDisplay - 1, place = at / 2, half = at % 2;
    const auto dots = uint32_t(juce::jmax(0, juce::roundToInt(value)));
    for (int row = 0; row < 4; ++row)
        m_display.dots[place / 16][place % 16][4 * half + row] = uint8_t(dots >> (5 * (3 - row)) & 0x1f);
}

// Whether SERVICE is up: the view keeps it to itself. An explicit instantiation may name private members ([temp.spec.general]), so
// it can be read without a change to the view.
bool serviceUp(const HardwareView&);
template <auto Up> struct ServiceOf
{
    friend bool serviceUp(const HardwareView& view) { return view.*Up; }
};
template struct ServiceOf<&HardwareView::m_service>;

namespace {

const juce::var& layoutJson()
{
    static const juce::var json = juce::JSON::parse(juce::String::fromUTF8(R100Panel::panel_json, R100Panel::panel_jsonSize));
    return json;
}
float number(const juce::var& v) { return float(double(v)); }
juce::Rectangle<float> boxOf(const juce::var& v) { return {number(v[0]), number(v[1]), number(v[2]), number(v[3])}; }

struct R100 : LemusMachine
{
    P processor;
    HardwareView panel{processor};

    juce::Component& view() override { return panel; }
    int valueCount() const override { return P::vCount; }
    float value(int index) const override { return processor.value(index); }
    void setValue(int index, float value) override { processor.setFromPage(index, value); }
    void setLamps(int bits) override { processor.setLamps(bits); }
    void setLevel(int index, float value) override { processor.setReading(index, value); }
    void idle() override // 30 times a second, as upstream's timer
    {
        const auto now = juce::Time::getMillisecondCounter();
        if (now - m_last < 30) return;
        m_last = now;
        panel.timerCallbackForTests();
    }

    bool serviceShown() const { return serviceUp(panel); }

    // "value:<row of the table>", "rear", "service", "sync". POWER and the metronome's cable are where REAR shows them, the kit's
    // ROM where SERVICE does.
    juce::Point<float> place(const juce::String& part) const override
    {
        const juce::Point<float> nowhere{-1, -1};
        const float s = HardwareView::kPxPerMm;
        lemus::panel::Bar bar{panel.getWidth(), panel.panelHeight(), HardwareView::kBarHeight};
        const int items[] = {bar.add(lemus::panel::Bar::kSync, ""), bar.add(lemus::panel::Bar::kRear, "")};
        if (part == "sync") return bar[items[0]].getCentre();
        if (part == "rear") return bar[items[1]].getCentre();
        if (part == "service") return panel.servicePillForTests().getCentre();
        if (!part.startsWith("value:")) return nowhere;
        const int row = part.substring(6).getIntValue();
        if (row < 0 || row >= P::vCount) return nowhere;
        if (row == P::v_sync) return place("sync");
        const bool rear = panel.rearShown(), service = serviceShown();
        if (row == P::v_power) return rear ? panel.jackForTests("POWER") : nowhere;
        if (row == P::v_cable) return rear ? panel.jackForTests("METRO.") : nowhere;
        if (row == P::v_kit) return service ? panel.u24ForTests() : nowhere;
        if (rear || service) return nowhere;
        const auto& json = layoutJson();
        if (row >= P::v_pad_bd)
        {
            for (const auto& pad : *json["pads"].getArray())
                if (int(pad["pad"]) == row - P::v_pad_bd) return boxOf(pad["box"]).getCentre() * s;
            return nowhere;
        }
        if (row >= P::v_key_group)
        {
            const int key = kKeyOf[row - P::v_key_group];
            if (key >= kCmd1Down && key <= kCmd8Up)
            {
                const bool upper = ((key - kCmd1Down) & 4) != 0;
                const int n = ((key - kCmd1Down) & 3) + (key >= kCmd5Down ? 5 : 1);
                for (const auto& rocker : *json["rockers"].getArray())
                    if (int(rocker["n"]) == n)
                    {
                        const auto box = boxOf(rocker["box"]);
                        return juce::Point<float>(box.getCentreX(), box.getY() + box.getHeight() * (upper ? 0.25f : 0.75f)) * s;
                    }
                return nowhere;
            }
            for (const auto& item : *json["keys"].getArray())
                if (int(item["key"]) == key) return boxOf(item["box"]).getCentre() * s;
            return nowhere;
        }
        for (const auto& knob : *json["knobs"].getArray())
            if (knob["id"].toString() == (row == P::v_volume ? "volume" : "metronome")) return juce::Point<float>(number(knob["c"][0]), number(knob["c"][1])) * s;
        return nowhere;
    }
    int unmappedControls() const override
    {
        auto& self = const_cast<R100&>(*this);
        const auto was = panel.rearShown() ? HardwareView::View::Rear : serviceShown() ? HardwareView::View::Service : HardwareView::View::Front;
        std::vector<bool> seen(size_t(P::vCount), false);
        for (const auto side : {HardwareView::View::Front, HardwareView::View::Rear, HardwareView::View::Service})
        {
            self.panel.show(side);
            for (int i = 0; i < P::vCount; ++i) seen[size_t(i)] = seen[size_t(i)] || place("value:" + juce::String(i)).x >= 0;
        }
        self.panel.show(was);
        return int(std::count(seen.begin(), seen.end(), false));
    }

private:
    juce::uint32 m_last = 0;
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<R100>(); }
