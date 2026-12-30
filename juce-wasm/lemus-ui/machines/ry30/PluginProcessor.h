/*
 * PluginProcessor.h — stands in for upstream's machines/ry30/plugin/PluginProcessor.h, which HardwareView.cpp includes by this
 * name. Same class name and the members the view calls; the sound is the worklet's.
 */
#pragma once

#include "LemusLcd.h"
#include "LemusMachine.h"
#include "ry30/core/machine.h"
#include "host/Artwork.h"

#include <array>

namespace ry30 {
std::vector<lemus::ArtworkPlace> artworkPlaces(); // in HardwareView.cpp
} // namespace ry30

class RY30Processor : public LemusStandInProcessor
{
public:
    // src/packages/lemus-ry30/machine.ts, through the engine's own list
    enum Value {
#define P(id, name, min, max, def, continuous) v_##id,
#include "../../../../lemus-wasm/src/machines/ry30_params.inc"
#undef P
        vCount
    };
    static constexpr int kPanelKeys = v_pad_a - v_key_pattern;
    // From the page (LemusDrumPanel.tsx): the song's tempo while it clocks the unit, a flag per ROM file, then lemus_levels: the
    // display and its cursor
    enum Reading { rBpm, rRoms, rDisplay = rRoms + 4, rCursor = rDisplay + LemusLcd<2, ry30::kLcdColumns>::kLevels };

    // Upstream's, as the view reads it (PluginProcessor.h)
    struct Display
    {
        uint8_t text[2][ry30::kLcdColumns]{};
        uint8_t cgram[64]{};
        bool on = false;
        int cursor = -1;
        bool blink = false, underline = false;
        bool beatLed = false, senseLed = false;
        std::array<bool, ry30::kKeyCount> keys{};
        std::array<bool, ry30::kPadCount> pads{};
        bool footswitch = false;
        bool running = false;
    };
    static constexpr int kPadBase = 100;
    static constexpr float kSharpPxPerMm = 10.0f;
    static constexpr const char *kVolumeId = "volume", *kDataId = "data", *kWheelId = "wheel", *kSelectorId = "selector", *kSyncId = "sync";
    static const juce::StringArray& selectorNames();
    static bool standaloneApp() { return false; }

    RY30Processor();

    const juce::String getName() const override { return "RY30"; }
    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    bool romLoaded() const;
    const std::vector<uint8_t>& lcdFont() const { return m_lcd.font(); }
    void setKey(int key, bool down, float velocity = 1.0f);
    void setFootswitch(bool pressed);
    bool powered() const { return m_power; }
    void setPowered(bool on);
    bool indivOn(int) const { return false; } // one output here
    bool asleep() const { return false; }
    bool synced() const { return m_params.getRawParameterValue(kSyncId)->load() >= 0.5f; }
    Display display() const { return m_display; }

    float value(int index) const;
    void setFromPage(int index, float value);
    void setLamps(int bits);
    void setReading(int index, float value);
    void show(); // before the view looks at the display

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout layout();
    void parameterMoved(int index) override;

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    LemusLcd<2, ry30::kLcdColumns> m_lcd;
    Display m_display;
    std::array<bool, 4> m_roms{};
    bool m_power = true;
};
