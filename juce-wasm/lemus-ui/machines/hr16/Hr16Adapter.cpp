/*
 * Hr16Adapter.cpp — upstream's HR-16 and HR-16:B panel (machines/hr16/plugin/HardwareView.cpp) behind LemusMachine.h.
 *
 * The function between the two marks is upstream's machines/hr16/plugin/PluginProcessor.cpp (commit in
 * lemus-wasm/upstream/COMMIT), so names, ranges and texts are the plugin's own; the table
 * (src/packages/lemus-hr16/machine.ts) has the same units.
 */
#include "HardwareView.h"

#include "HR16Panel.h"

#include <algorithm>

// ── from upstream ──

juce::AudioProcessorValueTreeState::ParameterLayout Hr16Processor::layout()
{
	juce::AudioProcessorValueTreeState::ParameterLayout l;
	const auto attrs = juce::AudioParameterFloatAttributes().withStringFromValueFunction([](float v, int) { return juce::String(v, 2); });
	// VOLUME (OUT 1) and the data slider, SELECT as the panel prints it, on a 0-10 scale (the panel
	// prints none)
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kVolumeId, 1), "Volume", juce::NormalisableRange<float>(0.0f, 10.0f), 8.0f, attrs));
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kSliderId, 1), "Select", juce::NormalisableRange<float>(0.0f, 10.0f), 5.0f, attrs));
	l.add(std::make_unique<juce::AudioParameterBool>(juce::ParameterID(kSyncId, 1), "Sync", false));
	return l;
}

// ── to here ──

namespace {
using P = Hr16Processor;

// The table's row of each of the plugin's parameters, in the order layout() makes them
constexpr int kRows[] = {P::v_volume, P::v_slider, P::v_sync};
int paramOf(int row) { return int(std::find(std::begin(kRows), std::end(kRows), row) - std::begin(kRows)); }
} // namespace

Hr16Processor::Hr16Processor() : m_params(*this, nullptr, "hr16", layout())
{
    jassert(getParameters().size() == int(std::size(kRows)));
    setLamps(0);
    show();
    listenToParameters();
}

void Hr16Processor::parameterMoved(int index) { lemusValueChanged(kRows[index], value(kRows[index])); }

bool Hr16Processor::romLoaded() const { return std::all_of(m_roms.begin(), m_roms.end(), [](bool there) { return there; }); }

void Hr16Processor::setPowered(bool on)
{
    m_power = on;
    lemusValueChanged(v_power, on ? 1.0f : 0.0f);
}

void Hr16Processor::setKey(int key, bool down, float)
{
    bool& now = key >= kPadBase ? m_display.pads[size_t(key - kPadBase)] : m_display.keys[size_t(key)];
    if (now == down) return;
    now = down;
    lemusValueChanged(key >= kPadBase ? v_pad_kick + key - kPadBase : v_key_copy + key, down ? 1.0f : 0.0f);
}

float Hr16Processor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index >= v_pad_kick) return m_display.pads[size_t(index - v_pad_kick)] ? 1.0f : 0.0f;
    if (index >= v_key_copy) return m_display.keys[size_t(index - v_key_copy)] ? 1.0f : 0.0f;
    if (index == v_power) return m_power ? 1.0f : 0.0f;
    return parameterValue(paramOf(index));
}

void Hr16Processor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    const bool on = value >= 0.5f;
    if (index >= v_pad_kick) m_display.pads[size_t(index - v_pad_kick)] = on;
    else if (index >= v_key_copy) m_display.keys[size_t(index - v_key_copy)] = on;
    else if (index == v_power) m_power = on;
    else setParameterValue(paramOf(index), value);
}

// lemus_lamps: PATT and SONG share a bit of the latch and one of them is lit while the unit is on. The view has no other word
// for neither, and takes it from the latch as upstream sends it for a unit that is off.
void Hr16Processor::setLamps(int bits)
{
    m_display.leds = uint8_t(~bits & 0xff);
    if ((bits & 0x101) == 0) m_display.leds = 0xfe;
}

void Hr16Processor::setReading(int index, float value)
{
    if (index >= rRoms && index < rModel) m_roms[size_t(index - rRoms)] = value >= 0.5f;
    if (index == rModel) m_model = value >= 0.5f ? hr16::Model::Hr16b : hr16::Model::Hr16;
    if (index >= rDisplay && index < rCursor) m_lcd.setLevel(index - rDisplay, value);
    if (index == rCursor)
    {
        const int code = juce::roundToInt(value);
        m_display.cursor = (code & 63) - 1;
        m_display.underline = (code & 64) != 0;
        m_display.blink = (code & 128) != 0;
    }
}

void Hr16Processor::show()
{
    m_lcd.show();
    m_display.on = m_lcd.on;
    std::copy_n(&m_lcd.text[0][0], 32, &m_display.text[0][0]);
}

namespace {

using hr16::HardwareView;

const juce::var& layoutJson()
{
    static const juce::var json = juce::JSON::parse(juce::String::fromUTF8(HR16Panel::panel_json, HR16Panel::panel_jsonSize));
    return json;
}
float number(const juce::var& v) { return float(double(v)); }

// The view looks at the model once, when it is made, so the other model gets a view of its own
struct Hr16 : LemusMachine
{
    P processor;
    juce::Component frame;
    std::unique_ptr<HardwareView> panel;
    hr16::Model shown = hr16::Model::Hr16;

    Hr16() { open(); }
    ~Hr16() override { panel.reset(); }

    void open()
    {
        panel.reset();
        shown = processor.model();
        panel = std::make_unique<HardwareView>(processor);
        frame.setSize(panel->getWidth(), panel->getHeight());
        frame.addAndMakeVisible(*panel);
    }
    juce::Component& view() override { return frame; }
    int valueCount() const override { return P::vCount; }
    float value(int index) const override { return processor.value(index); }
    void setValue(int index, float value) override { processor.setFromPage(index, value); }
    void setLamps(int bits) override { processor.setLamps(bits); }
    void setLevel(int index, float value) override { processor.setReading(index, value); }
    void idle() override // 30 times a second, as upstream's timer
    {
        if (shown != processor.model())
        {
            const bool rear = panel->rearShown();
            open();
            panel->showRear(rear);
        }
        const auto now = juce::Time::getMillisecondCounter();
        if (now - m_last < 30) return;
        m_last = now;
        processor.show();
        panel->timerCallbackForTests();
    }

    // "value:<row of the table>", "rear", "sync". POWER is where REAR shows it.
    juce::Point<float> place(const juce::String& part) const override
    {
        const juce::Point<float> nowhere{-1, -1};
        const float s = HardwareView::kPxPerMm;
        lemus::panel::Bar bar{panel->getWidth(), panel->panelHeight(), HardwareView::kBarHeight};
        const int items[] = {bar.add(lemus::panel::Bar::kSync, ""), bar.add(lemus::panel::Bar::kRear, "")};
        if (part == "sync") return bar[items[0]].getCentre();
        if (part == "rear") return bar[items[1]].getCentre();
        if (!part.startsWith("value:")) return nowhere;
        const int row = part.substring(6).getIntValue();
        if (row < 0 || row >= P::vCount) return nowhere;
        if (row == P::v_sync) return place("sync");
        const auto& json = layoutJson();
        const bool rear = panel->rearShown();
        if (row == P::v_power)
        {
            const auto& back = json["rear"];
            const float scale = float(panel->getWidth()) / number(back["size"][0]);
            const float top = (float(panel->panelHeight()) - number(back["size"][1]) * scale) / 2;
            for (const auto& jack : *back["jacks"].getArray())
                if (rear && bool(jack["power"])) return {number(jack["x"]) * scale, top + number(back["jack_y"]) * scale};
            return nowhere;
        }
        if (rear) return nowhere;
        if (row >= P::v_pad_kick)
        {
            for (const auto& pad : *json["pads"].getArray())
                if (int(pad["pad"]) == row - P::v_pad_kick)
                    return juce::Point<float>(number(pad["box"][0]) + number(pad["box"][2]) / 2, number(pad["box"][1]) + number(pad["box"][3]) / 2) * s;
            return nowhere;
        }
        if (row >= P::v_key_copy)
        {
            for (const auto& key : *json["keys"].getArray())
                if (int(key["key"]) == row - P::v_key_copy) return juce::Point<float>(number(key["c"][0]), number(key["c"][1])) * s;
            return nowhere;
        }
        for (const auto& slider : *json["sliders"].getArray())
        {
            if (slider["id"].toString() != (row == P::v_volume ? "volume" : "slider")) continue;
            const float top = number(slider["y"][0]), bottom = number(slider["y"][1]);
            return juce::Point<float>(number(slider["x"]), bottom - (bottom - top) * processor.value(row) / 10.0f) * s;
        }
        return nowhere;
    }
    int unmappedControls() const override
    {
        const bool was = panel->rearShown();
        std::vector<bool> seen(size_t(P::vCount), false);
        for (const bool side : {false, true})
        {
            panel->showRear(side);
            for (int i = 0; i < P::vCount; ++i) seen[size_t(i)] = seen[size_t(i)] || place("value:" + juce::String(i)).x >= 0;
        }
        panel->showRear(was);
        return int(std::count(seen.begin(), seen.end(), false));
    }

private:
    juce::uint32 m_last = 0;
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Hr16>(); }
