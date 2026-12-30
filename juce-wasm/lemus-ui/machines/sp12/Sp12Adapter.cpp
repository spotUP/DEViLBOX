/*
 * Sp12Adapter.cpp — upstream's SP-12 panel (machines/sp12/plugin/HardwareView.cpp) behind LemusMachine.h.
 *
 * The function between the two marks is upstream's machines/sp12/plugin/PluginProcessor.cpp (commit in
 * lemus-wasm/upstream/COMMIT), so names, ranges and texts are the plugin's own. Its values run 0 to 1; the table
 * (src/packages/lemus-sp12/machine.ts) has them 0 to 10. SAMPLE GAIN stays where it is: there is nothing to sample.
 */
#include "HardwareView.h"

#include "SP12Panel.h"

#include <algorithm>
#include <cmath>

namespace {
// SAMPLE GAIN: drawn, but it does not turn
struct FixedKnob : juce::AudioParameterFloat
{
    using juce::AudioParameterFloat::AudioParameterFloat;
private:
    void setValue(float) override {}
};
} // namespace

// ── from upstream ──

juce::AudioProcessorValueTreeState::ParameterLayout SP12Processor::layout()
{
	juce::AudioProcessorValueTreeState::ParameterLayout l;
	const auto pct = juce::AudioParameterFloatAttributes().withStringFromValueFunction([](float v, int) { return juce::String(juce::roundToInt(v * 100)) + "%"; });
	// The sliders' travel 0-1, as the ADC reads it (bottom 0 V, top 5 V).
	for (int n = 0; n < 8; ++n)
		l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(sliderId(n), 1), "Slider " + juce::String(n + 1),
		                                                  juce::NormalisableRange<float>(0.0f, 1.0f), 0.0f, pct));
	// The pots' rotation 0-10 as the 0-1 of a knob, shown to two decimals (and typed in as 0-10).
	const auto rot = juce::AudioParameterFloatAttributes()
	                         .withStringFromValueFunction([](float v, int) { return juce::String(v * 10.0f, 2); })
	                         .withValueFromStringFunction([](const juce::String &t) { return juce::jlimit(0.0f, 1.0f, t.getFloatValue() / 10.0f); });
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID("mix", 1), "Mix Volume", juce::NormalisableRange<float>(0.0f, 1.0f), 0.85f, rot));
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID("metronome", 1), "Metronome Volume", juce::NormalisableRange<float>(0.0f, 1.0f), 0.5f, rot));
	l.add(std::make_unique<FixedKnob>(juce::ParameterID("samplegain", 1), "Sample Gain", juce::NormalisableRange<float>(0.0f, 1.0f), 0.7f, rot));
	l.add(std::make_unique<juce::AudioParameterBool>(juce::ParameterID(kSyncId, 1), "Sync to Host", false));
	return l;
}

// ── to here ──

namespace {
using P = SP12Processor;

// The table's row of each of the plugin's parameters, in the order layout() makes them
constexpr int kNoRow = -1;
constexpr int kRows[] = {P::v_slider_1, P::v_slider_2, P::v_slider_3, P::v_slider_4, P::v_slider_5, P::v_slider_6, P::v_slider_7, P::v_slider_8,
    P::v_mix, P::v_metronome, kNoRow, P::v_sync};
int paramOf(int row) { return int(std::find(std::begin(kRows), std::end(kRows), row) - std::begin(kRows)); }

// The key matrix number of each key row (lemus-wasm/src/machines/sp12.cpp)
constexpr int kKeyOf[P::kPanelKeys] = {22, 21, 20, 29, 28, 27, 26, 25, 35, 36, 37, 38, 39, 30, 31, 32, 33, 34, 23, 16, 17, 18, 19, 10, 11, 12, 13, 24, 15,
    7, 6, 5, 4, 3, 2, 1, 0, 8, 9, 14};
} // namespace

SP12Processor::SP12Processor() : m_params(*this, nullptr, "SP12", layout())
{
    jassert(getParameters().size() == int(std::size(kRows)));
    showDots();
    listenToParameters();
}

void SP12Processor::parameterMoved(int index)
{
    if (kRows[index] != kNoRow) lemusValueChanged(kRows[index], value(kRows[index]));
}

bool SP12Processor::romLoaded() const { return m_rom || std::all_of(m_roms.begin() + 2, m_roms.begin() + 9, [](bool there) { return there; }); }

void SP12Processor::setPowered(bool on)
{
    m_power = on;
    lemusValueChanged(v_power, on ? 1.0f : 0.0f);
}

void SP12Processor::setKey(int matrix, bool down)
{
    if (m_keys[size_t(matrix)] == down) return;
    m_keys[size_t(matrix)] = down;
    lemusValueChanged(v_key_set_up + int(std::find(std::begin(kKeyOf), std::end(kKeyOf), matrix) - std::begin(kKeyOf)), down ? 1.0f : 0.0f);
}

void SP12Processor::setFootswitch(int n, bool closed)
{
    if (m_feet[size_t(n)] == closed) return;
    m_feet[size_t(n)] = closed;
    lemusValueChanged(v_foot_run + 2 - n, closed ? 1.0f : 0.0f);
}

void SP12Processor::setCable(int jack, bool in)
{
    if (jack >= 8) return; // MET OUT: the click is in the mix anyway, and there is nowhere else for it to go
    m_cables[size_t(jack)] = in;
    lemusValueChanged(v_plug_1 + jack, in ? 1.0f : 0.0f);
}

float SP12Processor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index >= v_key_set_up) return m_keys[size_t(kKeyOf[index - v_key_set_up])] ? 1.0f : 0.0f;
    if (index >= v_foot_run) return m_feet[size_t(2 - (index - v_foot_run))] ? 1.0f : 0.0f;
    if (index >= v_plug_1) return m_cables[size_t(index - v_plug_1)] ? 1.0f : 0.0f;
    if (index == v_power) return m_power ? 1.0f : 0.0f;
    const float v = parameterValue(paramOf(index));
    return index == v_sync ? v : v * 10.0f;
}

void SP12Processor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    const bool on = value >= 0.5f;
    if (index >= v_key_set_up) m_keys[size_t(kKeyOf[index - v_key_set_up])] = on;
    else if (index >= v_foot_run) m_feet[size_t(2 - (index - v_foot_run))] = on;
    else if (index >= v_plug_1) m_cables[size_t(index - v_plug_1)] = on;
    else if (index == v_power) m_power = on;
    else setParameterValue(paramOf(index), index == v_sync ? value : value / 10.0f);
}

void SP12Processor::setLamps(int bits)
{
    m_display.leds8C = uint8_t(~bits & 0xff);
    m_display.leds90 = uint8_t(~(bits >> 8) & 0xff);
}

void SP12Processor::setReading(int index, float value)
{
    if (index >= rRoms && index < rDisplay) m_roms[size_t(index - rRoms)] = value >= 0.5f;
    if (index >= rDisplay) m_lcd.setLevel(index - rDisplay, value);
}

void SP12Processor::showDots()
{
    m_lcd.show();
    m_display.on = m_lcd.on;
    std::copy_n(&m_lcd.text[0][0], 32, &m_display.text[0][0]);
}

// Where the rear begins and which side is shown: the view keeps both to itself. An explicit instantiation may name private
// members ([temp.spec.general]), so they can be read without a change to the view.
using sp12::HardwareView;
bool rearShown(const HardwareView&);
juce::Rectangle<float> rearFrame(const HardwareView&);
template <auto Rear, auto Area> struct RearOf
{
    friend bool rearShown(const HardwareView& view) { return view.*Rear; }
    friend juce::Rectangle<float> rearFrame(const HardwareView& view) { return (view.*Area)(); }
};
template struct RearOf<&HardwareView::m_rear, &HardwareView::rearArea>;

namespace {

const juce::var& layoutJson()
{
    static const juce::var json = juce::JSON::parse(juce::String::fromUTF8(SP12Panel::panel_json, SP12Panel::panel_jsonSize));
    return json;
}
float number(const juce::var& v) { return float(double(v)); }

struct Sp12 : LemusMachine
{
    P processor;
    HardwareView panel{processor};

    Sp12() { panel.setSize(HardwareView::kWidth, HardwareView::kHeight); }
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
        processor.showDots();
        panel.timerCallbackForTests();
    }

    // "value:<row of the table>", "rear", "sync". POWER, the cables and the foot switches are where REAR shows them.
    juce::Point<float> place(const juce::String& part) const override
    {
        const juce::Point<float> nowhere{-1, -1};
        lemus::panel::Bar bar{HardwareView::kWidth, HardwareView::kPanelHeight, HardwareView::kBarHeight};
        bar.add(lemus::panel::inputPillWidth("SAMPLE INPUT"), "");
        const int items[] = {bar.add(lemus::panel::Bar::kSync, ""), bar.add(lemus::panel::Bar::kRear, "")};
        if (part == "sync") return bar[items[0]].getCentre();
        if (part == "rear") return bar[items[1]].getCentre();
        if (!part.startsWith("value:")) return nowhere;
        const int row = part.substring(6).getIntValue();
        if (row < 0 || row >= P::vCount) return nowhere;
        if (row == P::v_sync) return place("sync");
        const auto& json = layoutJson();
        const bool rear = rearShown(panel);
        const auto a = rearFrame(panel);
        const auto mm = [](float x, float y) { return juce::Point<float>(x, y) * HardwareView::kPxPerMm; };
        if (row == P::v_power)
        {
            for (const auto& part : *json["rear"]["upper"].getArray())
                if (rear && part["id"].toString() == "power") return mm(number(part["x"]) + a.getX(), number(part["y"]) + a.getY());
            return nowhere;
        }
        if (row >= P::v_plug_1 && row < P::v_key_set_up)
        {
            static const char* const feet[3] = {"foot_run_stop", "foot_step_end_rep", "foot_tap_auto_rep"};
            const juce::String id = row >= P::v_foot_run ? juce::String(feet[row - P::v_foot_run]) : "out_" + juce::String(row - P::v_plug_1 + 1);
            for (const auto& jack : *json["rear"]["connectors"].getArray())
                if (rear && jack["id"].toString() == id) return mm(number(jack["x"]) + a.getX(), number(jack["y"]) + a.getY());
            return nowhere;
        }
        if (rear) return nowhere;
        if (row >= P::v_key_set_up)
        {
            // panel.json has the schematic's numbers, which the panel's board mirrors for PLAY 1 to 8 (Unit::kPadKeys)
            const auto matrixOf = [](const juce::var& key)
            {
                const juce::String id = key["id"].toString();
                return id.startsWith("play_") ? sp12::Unit::kPadKeys[id.getTrailingIntValue() - 1] : int(key["matrix"]["index"]);
            };
            for (const auto& key : *json["keys"].getArray())
                if (matrixOf(key) == kKeyOf[row - P::v_key_set_up]) return mm(number(key["centre"][0]), number(key["centre"][1]));
            return nowhere;
        }
        if (row >= P::v_slider_1 && row < P::v_slider_1 + 8)
        {
            const auto& sliders = json["sliders"];
            const float top = number(sliders["travel"]["top"]), bottom = number(sliders["travel"]["bottom"]);
            return mm(number(sliders["items"][row - P::v_slider_1]["x"]), bottom - (bottom - top) * processor.value(row) / 10.0f);
        }
        for (const auto& knob : *json["knobs"].getArray())
            if (knob["id"].toString() == (row == P::v_mix ? "mix_volume" : "metronome_volume")) return mm(number(knob["centre"][0]), number(knob["centre"][1]));
        return nowhere;
    }
    int unmappedControls() const override
    {
        auto& self = const_cast<Sp12&>(*this);
        const bool was = rearShown(panel);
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

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Sp12>(); }
