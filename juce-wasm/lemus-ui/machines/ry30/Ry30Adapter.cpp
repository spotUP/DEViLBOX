/*
 * Ry30Adapter.cpp — upstream's RY30 panel (machines/ry30/plugin/HardwareView.cpp) behind LemusMachine.h.
 *
 * The functions between the two marks are upstream's machines/ry30/plugin/PluginProcessor.cpp (commit in
 * lemus-wasm/upstream/COMMIT), so names, ranges and texts are the plugin's own; the table
 * (src/packages/lemus-ry30/machine.ts) has the same units.
 */
#include "HardwareView.h"

#include "RY30Panel.h"

#include <algorithm>

// ── from upstream ──

const juce::StringArray &RY30Processor::selectorNames()
{
	static const juce::StringArray names{"PITCH", "DECAY", "PAN", "FILTER", "BALANCE"};
	return names;
}

juce::AudioProcessorValueTreeState::ParameterLayout RY30Processor::layout()
{
	juce::AudioProcessorValueTreeState::ParameterLayout l;
	auto two = [](const juce::String &unit = {}) {
		return juce::AudioParameterFloatAttributes()
		    .withStringFromValueFunction([unit](float v, int) { return juce::String(v, 2) + unit; })
		    .withValueFromStringFunction([](const juce::String &s) { return s.retainCharacters("+-.0123456789").getFloatValue(); });
	};
	auto signedTwo = juce::AudioParameterFloatAttributes()
	                     .withStringFromValueFunction([](float v, int) { return (v > 0.0049f ? "+" : "") + juce::String(v, 2); })
	                     .withValueFromStringFunction([](const juce::String &s) { return s.retainCharacters("+-.0123456789").getFloatValue(); });
	// VOLUME and DATA on a 0-10 scale (the panel prints none), the wheel about its centre (it springs
	// back there), the PARAMETER selector by its positions
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kVolumeId, 1), "Volume", juce::NormalisableRange<float>(0.0f, 10.0f), 8.0f, two()));
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kDataId, 1), "Data", juce::NormalisableRange<float>(0.0f, 10.0f), 5.0f, two()));
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kWheelId, 1), "Control Wheel", juce::NormalisableRange<float>(-5.0f, 5.0f), 0.0f, signedTwo));
	l.add(std::make_unique<juce::AudioParameterChoice>(juce::ParameterID(kSelectorId, 1), "Parameter Selector", selectorNames(), 0));
	l.add(std::make_unique<juce::AudioParameterBool>(juce::ParameterID(kSyncId, 1), "Sync", false));
	return l;
}

// ── to here ──

namespace {
using P = RY30Processor;
using namespace ry30;

// The table's row of each of the plugin's parameters, in the order layout() makes them
constexpr int kRows[] = {P::v_volume, P::v_data, P::v_wheel, P::v_selector, P::v_sync};
int paramOf(int row) { return int(std::find(std::begin(kRows), std::end(kRows), row) - std::begin(kRows)); }

// The key matrix place of each key row and the pad of each pad row (lemus-wasm/src/machines/ry30.cpp), and the keys' names in
// docs/panel.json
constexpr int kKeyOf[P::kPanelKeys] = {kPattern, kSong, kUtility, kNum7, kNum8, kNum9, kTempo, kPadBank, kVoiceEdit, kNum4, kNum5, kNum6, kMacroRec,
    kPageMinus, kPagePlus, kNum1, kNum2, kNum3, kMacro, kExit, kEnter, kPage, kNum0, kMinus, kRec, kStop, kStart, kDec, kInc, kLeft, kRight, kSense, kClear};
constexpr const char* kKeyNames[P::kPanelKeys] = {"PATTERN", "SONG", "UTILITY", "7", "8", "9", "TEMPO", "PAD BANK", "VOICE EDIT", "4", "5", "6", "MACRO REC",
    "PAGE-", "PAGE+", "1", "2", "3", "MACRO", "EXIT", "ENTER", "PAGE", "0", "-", "REC", "STOP/CONTINUE", "START", "DEC", "INC", "<", ">", "SENSE", "CLEAR"};
constexpr int kPadOf[kPadCount] = {kPadA, kPadB, kPadC, kPadD, kPadE, kPadF, kPadG, kPadH, kPadI, kPadJ, kPadK, kPadL};
template <typename List> int rowOf(const List& list, int id) { return int(std::find(std::begin(list), std::end(list), id) - std::begin(list)); }
} // namespace

RY30Processor::RY30Processor() : m_params(*this, nullptr, "ry30", layout())
{
    jassert(getParameters().size() == int(std::size(kRows)));
    show();
    listenToParameters();
}

void RY30Processor::parameterMoved(int index) { lemusValueChanged(kRows[index], value(kRows[index])); }

bool RY30Processor::romLoaded() const { return std::all_of(m_roms.begin(), m_roms.end(), [](bool there) { return there; }); }

void RY30Processor::setPowered(bool on)
{
    m_power = on;
    lemusValueChanged(v_power, on ? 1.0f : 0.0f);
}

void RY30Processor::setFootswitch(bool pressed)
{
    if (m_display.footswitch == pressed) return;
    m_display.footswitch = pressed;
    lemusValueChanged(v_foot, pressed ? 1.0f : 0.0f);
}

void RY30Processor::setKey(int key, bool down, float)
{
    const bool pad = key >= kPadBase;
    bool& now = pad ? m_display.pads[size_t(key - kPadBase)] : m_display.keys[size_t(key)];
    if (now == down) return;
    now = down;
    lemusValueChanged(pad ? v_pad_a + rowOf(kPadOf, key - kPadBase) : v_key_pattern + rowOf(kKeyOf, key), down ? 1.0f : 0.0f);
}

float RY30Processor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index >= v_pad_a) return m_display.pads[size_t(kPadOf[index - v_pad_a])] ? 1.0f : 0.0f;
    if (index >= v_key_pattern) return m_display.keys[size_t(kKeyOf[index - v_key_pattern])] ? 1.0f : 0.0f;
    if (index == v_foot) return m_display.footswitch ? 1.0f : 0.0f;
    if (index == v_power) return m_power ? 1.0f : 0.0f;
    return parameterValue(paramOf(index));
}

void RY30Processor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    const bool on = value >= 0.5f;
    if (index >= v_pad_a) m_display.pads[size_t(kPadOf[index - v_pad_a])] = on;
    else if (index >= v_key_pattern) m_display.keys[size_t(kKeyOf[index - v_key_pattern])] = on;
    else if (index == v_foot) m_display.footswitch = on;
    else if (index == v_power) m_power = on;
    else setParameterValue(paramOf(index), value);
}

void RY30Processor::setLamps(int bits) // lemus_lamps
{
    m_display.beatLed = (bits & 1) != 0;
    m_display.senseLed = (bits & 2) != 0;
    m_display.running = (bits & 4) != 0;
}

void RY30Processor::setReading(int index, float value)
{
    if (index >= rRoms && index < rDisplay) m_roms[size_t(index - rRoms)] = value >= 0.5f;
    if (index >= rDisplay && index < rCursor) m_lcd.setLevel(index - rDisplay, value);
    if (index == rCursor)
    {
        const int code = juce::roundToInt(value);
        m_display.cursor = (code & 63) - 1;
        m_display.underline = (code & 64) != 0;
        m_display.blink = (code & 128) != 0;
    }
}

void RY30Processor::show()
{
    m_lcd.show();
    m_display.on = m_lcd.on;
    std::copy_n(&m_lcd.text[0][0], 2 * kLcdColumns, &m_display.text[0][0]);
}

// Where the rear begins: the view keeps it to itself. An explicit instantiation may name private members ([temp.spec.general]),
// so it can be read without a change to the view.
juce::Point<float> rearStart(const HardwareView&);
template <auto Origin> struct RearOf
{
    friend juce::Point<float> rearStart(const HardwareView& view) { return (view.*Origin)(); }
};
template struct RearOf<&HardwareView::rearOrigin>;

namespace {

const juce::var& layoutJson()
{
    static const juce::var json = juce::JSON::parse(juce::String::fromUTF8(RY30Panel::panel_json, RY30Panel::panel_jsonSize));
    return json;
}
float number(const juce::var& v) { return float(double(v)); }
juce::Rectangle<float> boxOf(const juce::var& v) { return {number(v[0]), number(v[1]), number(v[2]), number(v[3])}; }

struct Ry30 : LemusMachine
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
        processor.show();
        panel.timerCallbackForTests();
    }

    // "value:<row of the table>", "rear", "sync". POWER and the foot switch are where REAR shows them.
    juce::Point<float> place(const juce::String& part) const override
    {
        const juce::Point<float> nowhere{-1, -1};
        const float s = HardwareView::kPxPerMm;
        lemus::panel::Bar bar{panel.getWidth(), panel.panelHeight(), HardwareView::kBarHeight};
        const int items[] = {bar.add(lemus::panel::Bar::kSync, ""), bar.add(lemus::panel::Bar::kRear, "")};
        if (part == "sync") return bar[items[0]].getCentre();
        if (part == "rear") return bar[items[1]].getCentre();
        if (!part.startsWith("value:")) return nowhere;
        const int row = part.substring(6).getIntValue();
        if (row < 0 || row >= P::vCount) return nowhere;
        if (row == P::v_sync) return place("sync");
        const auto& json = layoutJson();
        const auto& front = json["geometry"];
        const bool rear = panel.rearShown();
        if (row == P::v_power || row == P::v_foot)
        {
            const float scale = float(panel.getWidth()) / number(json["rear"]["size"][0]);
            for (const auto& jack : *json["rear"]["jacks"].getArray())
                if (rear && bool(jack[row == P::v_power ? "power" : "foot"]))
                    return rearStart(panel) + juce::Point<float>(number(jack["x"]), number(jack["y"])) * scale;
            return nowhere;
        }
        if (rear) return nowhere;
        if (row >= P::v_pad_a)
        {
            for (const auto& pad : *front["pads"].getArray())
                if (pad["letter"].toString()[0] == juce::juce_wchar('A' + row - P::v_pad_a)) return boxOf(pad["box"]).getCentre() * s;
            return nowhere;
        }
        if (row >= P::v_key_pattern)
        {
            for (const auto& key : *front["keys"].getArray())
                if (key["name"].toString() == kKeyNames[row - P::v_key_pattern]) return boxOf(key["box"]).getCentre() * s;
            return nowhere;
        }
        if (row == P::v_selector)
            return juce::Point<float>(boxOf(front["selector"]).getCentreX(), number(json["print"]["selector"]["y"][juce::roundToInt(processor.value(row))])) * s;
        // As HardwareView.cpp's Slider::capBox
        const auto slot = boxOf(front[row == P::v_volume ? "volume" : row == P::v_data ? "data" : "wheel"]);
        const float cap = row == P::v_wheel ? 4.0f : 7.0f, at = row == P::v_wheel ? (processor.value(row) + 5) / 10 : processor.value(row) / 10;
        return juce::Point<float>(slot.getCentreX(), slot.getBottom() - cap / 2 - (slot.getHeight() - cap) * at) * s;
    }
    int unmappedControls() const override
    {
        auto& self = const_cast<Ry30&>(*this);
        const bool was = panel.rearShown();
        std::vector<bool> seen(size_t(P::vCount), false);
        for (const bool side : {false, true})
        {
            self.panel.showRear(side);
            for (int i = 0; i < P::vCount; ++i) seen[size_t(i)] = seen[size_t(i)] || place("value:" + juce::String(i)).x >= 0;
        }
        self.panel.showRear(was);
        return int(std::count(seen.begin(), seen.end(), false));
    }

private:
    juce::uint32 m_last = 0;
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Ry30>(); }
