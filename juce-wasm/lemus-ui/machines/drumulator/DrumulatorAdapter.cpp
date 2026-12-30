/*
 * DrumulatorAdapter.cpp — upstream's Drumulator panel (machines/drumulator/plugin/HardwareView.cpp and HardwareService.cpp)
 * behind LemusMachine.h.
 *
 * The functions between the two marks are upstream's machines/drumulator/plugin/PluginProcessor.cpp (commit in
 * lemus-wasm/upstream/COMMIT), so names, ranges and texts are the plugin's own. Its trimmers run 0 to 1; the table
 * (src/packages/lemus-drumulator/machine.ts) has them 0 to 10.
 *
 * Added here: the foot switches. Upstream's rear draws their jacks and nothing more; here a click on one presses it.
 */
#include "HardwareView.h"

#include "DrumulatorPanel.h"

#include <algorithm>
#include <cmath>

// ── from upstream ──

namespace {

using Layout = juce::AudioProcessorValueTreeState::ParameterLayout;

// A knob or the slider on a 0-10 scale (the panel prints none).
void knob(Layout &l, const char *id, const char *name, float def)
{
	const auto attrs = juce::AudioParameterFloatAttributes().withStringFromValueFunction([](float v, int) { return juce::String(v, 2); })
	                       .withValueFromStringFunction([](const juce::String &t) { return t.getFloatValue(); });
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(id, 1), name, juce::NormalisableRange<float>(0.0f, 10.0f), def, attrs));
}

} // namespace

Layout DrumulatorProcessor::layout()
{
	Layout l;
	knob(l, kMixId, "Mix Volume", 7.5f);
	knob(l, kClickId, "Metronome Volume", 5.0f);
	knob(l, kSliderId, "Slider", 5.0f);
	l.add(std::make_unique<juce::AudioParameterBool>(juce::ParameterID(kSyncId, 1), "Sync", false));
	// SERVICE: a trimmer's wiper as the share of its travel toward +15 V
	const auto wiper = juce::AudioParameterFloatAttributes().withStringFromValueFunction([](float v, int) { return juce::String(v * 100.0f, 1) + " %"; })
	                       .withValueFromStringFunction([](const juce::String &t) { return t.getFloatValue() / 100.0f; });
	const float trim = float(factoryTrim());
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kRt4Id, 1), "RT4 Lo Tom IF Trim", juce::NormalisableRange<float>(0.0f, 1.0f), trim, wiper));
	l.add(std::make_unique<juce::AudioParameterFloat>(juce::ParameterID(kRt3Id, 1), "RT3 Mid Tom IF Trim", juce::NormalisableRange<float>(0.0f, 1.0f), trim, wiper));
	return l;
}

// ── to here ──

namespace {
using P = DrumulatorProcessor;
using namespace drumulator;

// The table's row of each of the plugin's parameters, in the order layout() makes them
constexpr int kRows[] = {P::v_mix, P::v_metronome, P::v_slider, P::v_sync, P::v_rt4, P::v_rt3};
int paramOf(int row) { return int(std::find(std::begin(kRows), std::end(kRows), row) - std::begin(kRows)); }
bool isTrimmer(int row) { return row == P::v_rt4 || row == P::v_rt3; }

// The unit's key of each key row (lemus-wasm/src/machines/drumulator.cpp); the foot switches are jacks, not keys
constexpr int kFoot = -1;
constexpr int kKeyOf[P::kPanelKeys] = {kPlayA, kPlayB, kPlayC, kPlayD, kRunStop, kFoot, kFoot, kCassette, kExtClock, kTempo, kAccent, kLevel, kSongSegment,
    kPercDrums, kSelectAuto, kRepeatSwing, kEndCopy, kMeasLength, kSegLength, kInsertErase, kDeleteRecord, kEnter, kClaveBass, kCowSnare, kClapRim,
    kHhoHiTom, kHhcMidTom, kRideLoTom, kLoadMetTrig, kSaveMem};
// The view's names of them (docs/panel.json)
constexpr const char* kIdOf[P::kPanelKeys] = {"playa", "playb", "playc", "playd", "runstop", "", "", "cassette", "extclock", "tempo", "accent", "level",
    "songseg", "percdrums", "selectauto", "repeatswing", "endcopy", "measlength", "seglength", "inserterase", "deleterecord", "enter", "clavebass",
    "cowsnare", "claprim", "hhohitom", "hhcmidtom", "ridelotom", "loadmet", "savemem"};
constexpr int kRunFoot = P::v_key_foot1;
} // namespace

DrumulatorProcessor::DrumulatorProcessor() : m_params(*this, nullptr, "drumulator", layout())
{
    jassert(getParameters().size() == int(std::size(kRows)));
    listenToParameters();
}

void DrumulatorProcessor::parameterMoved(int index) { lemusValueChanged(kRows[index], value(kRows[index])); }

void DrumulatorProcessor::setKey(int key, bool down)
{
    if (m_keys[size_t(key)] == down) return;
    const auto* row = std::find(std::begin(kKeyOf), std::end(kKeyOf), key);
    if (row == std::end(kKeyOf)) return;
    m_keys[size_t(key)] = down;
    lemusValueChanged(v_key_play_a + int(row - std::begin(kKeyOf)), down ? 1.0f : 0.0f);
}

void DrumulatorProcessor::setPowered(bool on)
{
    m_power = on;
    lemusValueChanged(v_power, on ? 1.0f : 0.0f);
}

void DrumulatorProcessor::setOscJumper(int tom, bool on)
{
    m_jumpers[size_t(tom & 1)] = on;
    lemusValueChanged(v_osc_lt + (tom & 1), on ? 1.0f : 0.0f);
}

void DrumulatorProcessor::toggleFoot(int i)
{
    m_feet[size_t(i)] = !m_feet[size_t(i)];
    lemusValueChanged(kRunFoot + i, m_feet[size_t(i)] ? 1.0f : 0.0f);
}

float DrumulatorProcessor::value(int index) const
{
    if (index < 0 || index >= vCount) return 0;
    if (index == kRunFoot || index == kRunFoot + 1) return foot(index - kRunFoot) ? 1.0f : 0.0f;
    if (index >= v_key_play_a) return m_keys[size_t(kKeyOf[index - v_key_play_a])] ? 1.0f : 0.0f;
    if (index == v_power) return m_power ? 1.0f : 0.0f;
    if (index == v_osc_lt || index == v_osc_mt) return m_jumpers[size_t(index - v_osc_lt)] ? 1.0f : 0.0f;
    const float v = parameterValue(paramOf(index));
    return isTrimmer(index) ? v * 10.0f : v;
}

void DrumulatorProcessor::setFromPage(int index, float value)
{
    if (index < 0 || index >= vCount) return;
    const bool on = value >= 0.5f;
    if (index == kRunFoot || index == kRunFoot + 1) m_feet[size_t(index - kRunFoot)] = on;
    else if (index >= v_key_play_a) m_keys[size_t(kKeyOf[index - v_key_play_a])] = on;
    else if (index == v_power) m_power = on;
    else if (index == v_osc_lt || index == v_osc_mt) m_jumpers[size_t(index - v_osc_lt)] = on;
    else setParameterValue(paramOf(index), isTrimmer(index) ? value / 10.0f : value);
}

DrumulatorProcessor::Display DrumulatorProcessor::display() const
{
    Display d;
    d.keys = m_keys;
    if (!m_rom || !m_power) return d;
    for (int i = 0; i < 4; ++i) d.lights.digits[size_t(i)] = uint8_t(juce::roundToInt(m_readings[size_t(rDigits + i)]));
    d.lights.leds = uint8_t(m_lamps & 0xff);
    d.midiMode = (m_lamps >> 8) & 1;
    return d;
}

// Where SERVICE has a control, for the checks: the view keeps its list to itself. An explicit instantiation may name private
// members ([temp.spec.general]), so it can be read without a change to the view.
using drumulator::HardwareView;
bool serviceShown(const HardwareView&);
juce::Point<float> servicePlace(const HardwareView&, const juce::String& id);
template <auto Shown, auto Items> struct ServiceOf
{
    friend bool serviceShown(const HardwareView& view) { return view.*Shown; }
    friend juce::Point<float> servicePlace(const HardwareView& view, const juce::String& id)
    {
        for (const auto& item : (view.*Items)())
            if (item.id == id) return item.r.getCentre();
        return {-1, -1};
    }
};
template struct ServiceOf<&HardwareView::m_service, &HardwareView::serviceItems>;

namespace {

const juce::var& layoutJson()
{
    static const juce::var json = juce::JSON::parse(juce::String::fromUTF8(DrumulatorPanel::panel_json, DrumulatorPanel::panel_jsonSize));
    return json;
}

// A foot switch at its jack on the rear: a plug in it and a ring round it while it is held down
struct FootJack : juce::Component
{
    FootJack(P& p, int which) : processor(p), index(which) { setRepaintsOnMouseActivity(true); }
    void mouseDown(const juce::MouseEvent&) override
    {
        processor.toggleFoot(index);
        repaint();
    }
    void paint(juce::Graphics& g) override
    {
        const auto r = getLocalBounds().toFloat().reduced(1.5f);
        if (processor.foot(index))
        {
            g.setColour(juce::Colour(0xff1a1a1d));
            g.fillEllipse(r.reduced(r.getWidth() * 0.14f));
            g.setColour(lemus::panel::col::accent);
            g.drawEllipse(r, 2.0f);
        }
        else if (isMouseOver())
        {
            g.setColour(lemus::panel::col::accent.withAlpha(0.6f));
            g.drawEllipse(r, 1.5f);
        }
    }
    P& processor;
    const int index;
};

struct Drumulator : LemusMachine
{
    P processor;
    HardwareView panel{processor};
    FootJack feet[2]{{processor, 0}, {processor, 1}};

    Drumulator()
    {
        panel.setSize(HardwareView::kWidth, HardwareView::kHeight);
        // Where paintRear puts the jacks RUN/STOP and REPEAT (docs/panel.json, mm on the rear)
        const float k = float(HardwareView::kWidth) / 404.0f, x0 = float(HardwareView::kWidth) / 2 - 189.7f * k, y0 = 150.0f + 8.0f * k;
        const float jacks[2] = {60.9f, 77.6f};
        for (int i = 0; i < 2; ++i)
        {
            feet[i].setBounds(juce::Rectangle<float>(15.0f * k, 15.0f * k).withCentre({x0 + jacks[i] * k, y0 + 12.7f * k}).toNearestInt());
            panel.addChildComponent(feet[i]);
        }
    }
    juce::Component& view() override { return panel; }
    int valueCount() const override { return P::vCount; }
    float value(int index) const override { return processor.value(index); }
    void setValue(int index, float value) override
    {
        processor.setFromPage(index, value);
        if (index == kRunFoot || index == kRunFoot + 1) feet[index - kRunFoot].repaint();
    }
    void setLamps(int bits) override { processor.setLamps(bits); }
    void setLevel(int index, float value) override { processor.setReading(index, value); }
    void setRom(bool loaded) override { processor.setRom(loaded); }
    void idle() override // 30 times a second, as upstream's timer
    {
        showFeet();
        const auto now = juce::Time::getMillisecondCounter();
        if (now - m_last < 30) return;
        m_last = now;
        panel.timerCallbackForTests();
    }
    void showFeet()
    {
        for (auto& foot : feet)
            if (foot.isVisible() != panel.rearShown()) foot.setVisible(panel.rearShown());
    }

    // "value:<row of the table>", "service", "rear", "sync". POWER and the foot switches are where REAR shows them and the
    // trimmers and the jumpers where SERVICE has them, once it is open.
    juce::Point<float> place(const juce::String& part) const override
    {
        const juce::Point<float> nowhere{-1, -1};
        lemus::panel::Bar bar{HardwareView::kWidth, HardwareView::kPanelHeight, HardwareView::kBarHeight};
        const int items[] = {bar.add(lemus::panel::Bar::kSync, ""), bar.add(lemus::panel::Bar::kRear, ""), bar.add(lemus::panel::Bar::kService, "")};
        if (part == "sync") return bar[items[0]].getCentre();
        if (part == "rear") return bar[items[1]].getCentre();
        if (part == "service") return bar[items[2]].getCentre();
        if (!part.startsWith("value:")) return nowhere;
        const int row = part.substring(6).getIntValue();
        if (row < 0 || row >= P::vCount) return nowhere;
        if (row == P::v_sync) return place("sync");
        const bool service = serviceShown(panel), rear = panel.rearShown();
        const auto mm = [](float x, float y) { return juce::Point<float>(x, y) * HardwareView::kPxPerMm; };
        if (row == P::v_power)
        {
            const float k = float(HardwareView::kWidth) / 404.0f;
            return rear ? juce::Point<float>(float(HardwareView::kWidth) / 2 + (43.4f - 189.7f) * k, 150.0f + (8.0f + 11.9f) * k) : nowhere;
        }
        if (row == kRunFoot || row == kRunFoot + 1) return rear ? feet[row - kRunFoot].getBounds().getCentre().toFloat() : nowhere;
        if (isTrimmer(row) || row == P::v_osc_lt || row == P::v_osc_mt)
            return service ? servicePlace(panel, row == P::v_rt4 ? "brt4" : row == P::v_rt3 ? "brt3" : row == P::v_osc_lt ? "ltosc" : "mtosc") : nowhere;
        if (service || rear) return nowhere;
        const auto& json = layoutJson();
        const auto point = [&](const char* list, const juce::String& id) {
            for (const auto& item : *json[list].getArray())
                if (item["id"].toString() == id) return mm(float(double(item["c"][0])), float(double(item["c"][1])));
            return juce::Point<float>{-1, -1};
        };
        if (row == P::v_mix) return point("knobs", "mix");
        if (row == P::v_metronome) return point("knobs", "click");
        if (row == P::v_slider)
        {
            const auto& s = json["slider"];
            const float lo = float(double(s["travel"][0])), hi = float(double(s["travel"][1]));
            return mm(float(double(s["slotX"])), hi - (hi - lo) * processor.value(row) / 10.0f);
        }
        const juce::String id = kIdOf[row - P::v_key_play_a];
        const auto key = point("keys", id);
        return key.x >= 0 ? key : point("pads", id);
    }
    int unmappedControls() const override
    {
        auto& self = const_cast<Drumulator&>(*this);
        std::vector<bool> seen(size_t(P::vCount), false);
        const auto look = [&] {
            for (int i = 0; i < P::vCount; ++i) seen[size_t(i)] = seen[size_t(i)] || place("value:" + juce::String(i)).x >= 0;
        };
        look();
        self.panel.showRear(true);
        look();
        self.panel.showServiceForTests(true);
        look();
        self.panel.showServiceForTests(false);
        return int(std::count(seen.begin(), seen.end(), false));
    }

private:
    juce::uint32 m_last = 0;
};

} // namespace

std::unique_ptr<LemusMachine> createLemusMachine() { return std::make_unique<Drumulator>(); }
