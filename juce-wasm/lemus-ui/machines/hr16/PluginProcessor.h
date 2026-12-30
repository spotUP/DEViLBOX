/*
 * PluginProcessor.h — stands in for upstream's machines/hr16/plugin/PluginProcessor.h, which HardwareView.cpp includes by this
 * name. Same class name and the members the view calls; the sound is the worklet's.
 */
#pragma once

#include "LemusLcd.h"
#include "LemusMachine.h"
#include "hr16/core/board.h"
#include "host/Artwork.h"

#include <array>

namespace hr16 {
enum class Model { Hr16, Hr16b };
std::vector<lemus::ArtworkPlace> artworkPlaces(Model model); // in HardwareView.cpp
} // namespace hr16

class Hr16Processor : public LemusStandInProcessor
{
public:
    // src/packages/lemus-hr16/machine.ts, through the engine's own list
    enum Value {
#define P(id, name, min, max, def, continuous) v_##id,
#include "../../../../lemus-wasm/src/machines/hr16_params.inc"
#undef P
        vCount
    };
    // From the page (LemusDrumPanel.tsx): the song's tempo while it clocks the unit, a flag per ROM file, the model (1: HR-16:B),
    // then lemus_levels: the display and its cursor
    enum Reading { rBpm, rRoms, rModel = rRoms + 4, rDisplay, rCursor = rDisplay + LemusLcd<2, 16>::kLevels };

    // Upstream's, as the view reads it (PluginProcessor.h)
    struct Display
    {
        uint8_t text[2][16]{};
        uint8_t cgram[64]{};
        bool on = false;
        int cursor = -1;
        bool blink = false, underline = false;
        uint8_t leds = 0xff;
        std::array<bool, hr16::kKeyCount> keys{};
        std::array<bool, hr16::kPadCount> pads{};
    };
    static constexpr int kPadBase = 100;
    static constexpr float kSharpPxPerMm = 10.4f;
    static constexpr const char *kVolumeId = "volume", *kSliderId = "slider", *kSyncId = "sync";
    static bool standaloneApp() { return false; }

    Hr16Processor();

    const juce::String getName() const override { return m_model == hr16::Model::Hr16b ? "HR-16:B" : "HR-16"; }
    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    hr16::Model model() const { return m_model; }
    bool romLoaded() const;
    const std::vector<uint8_t>& lcdFont() const { return m_lcd.font(); }
    void setKey(int key, bool down, float velocity = 1.0f);
    bool powered() const { return m_power; }
    void setPowered(bool on);
    bool out2On() const { return false; } // one output here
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
    LemusLcd<2, 16> m_lcd;
    Display m_display;
    std::array<bool, 4> m_roms{};
    hr16::Model m_model = hr16::Model::Hr16;
    bool m_power = true;
};
