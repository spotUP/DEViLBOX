/*
 * PluginProcessor.h — stands in for upstream's machines/r100/plugin/PluginProcessor.h, which HardwareView.cpp includes by this
 * name. Same class name and the members the view calls; the sound is the worklet's.
 */
#pragma once

#include "LemusMachine.h"
#include "r100/core/machine.h"
#include "host/Artwork.h"

#include <array>

namespace r100 {
std::vector<lemus::ArtworkPlace> artworkPlaces(); // in HardwareView.cpp
} // namespace r100

class R100Processor : public LemusStandInProcessor
{
public:
    // src/packages/lemus-r100/machine.ts, through the engine's own list
    enum Value {
#define P(id, name, min, max, def, continuous) v_##id,
#include "../../../../lemus-wasm/src/machines/r100_params.inc"
#undef P
        vCount
    };
    static constexpr int kPanelKeys = v_pad_bd - v_key_group;
    // From the page (LemusDrumPanel.tsx): the song's tempo while it clocks the unit, a flag per ROM file (the program's two, the
    // sounds, the characters, the two other kits, the factory memory), then lemus_levels: the display's dots
    static constexpr int kPlaces = 2 * 16;
    enum Reading { rBpm, rRoms, rDisplay = rRoms + 7, rEnd = rDisplay + 1 + 2 * kPlaces };

    // Upstream's, as the view reads it (PluginProcessor.h)
    struct Display
    {
        uint8_t dots[2][16][8]{};
        bool on = false;
        uint8_t ports[5]{};
        std::array<bool, r100::kKeyCount> keys{};
    };
    enum Kit { kStock, kElectronic, kJazz, kKits };
    static constexpr int kPadBase = 100;
    static constexpr int kMetroOut = 9;
    static constexpr float kSharpPxPerMm = 8.0f;
    static constexpr const char *kVolumeId = "volume", *kMetronomeId = "metronome", *kSyncId = "sync", *kKitId = "kit";
    static bool standaloneApp() { return false; }

    R100Processor();

    const juce::String getName() const override { return "R-100"; }
    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    bool romLoaded() const;
    const juce::String& revision() const { return m_revision; }
    int kit() const { return juce::jlimit(0, int(kKits) - 1, juce::roundToInt(m_params.getRawParameterValue(kKitId)->load())); }
    bool hasKit(int kit) const { return kit == kStock || m_roms[size_t(3 + kit)]; }
    void setKey(int key, bool down, float velocity = 1.0f);
    bool powered() const { return m_power; }
    void setPowered(bool on);
    bool outputOn(int) const { return false; } // one output here
    bool metronomeCable() const { return m_cable; }
    void setMetronomeCable(bool in);
    bool asleep() const { return false; }
    bool synced() const { return m_params.getRawParameterValue(kSyncId)->load() >= 0.5f; }
    Display display() const { return m_display; }

    float value(int index) const;
    void setFromPage(int index, float value);
    void setLamps(int bits);
    void setReading(int index, float value);

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout layout();
    void parameterMoved(int index) override;

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    Display m_display;
    // Which revision the loaded program is, only the worklet can tell: the board shows C, the one the table names first
    const juce::String m_revision{"C"};
    std::array<bool, 7> m_roms{};
    bool m_power = true, m_cable = false;
};
