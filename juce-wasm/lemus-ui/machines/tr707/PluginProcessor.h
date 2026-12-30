/*
 * PluginProcessor.h — stands in for upstream's machines/tr707/plugin/PluginProcessor.h, which HardwareView.cpp and
 * HardwareService.cpp include by this name. Same class name and the members the view calls; the sound is the worklet's.
 */
#pragma once

#include "LemusMachine.h"
#include "tr707/core/lcdmap.h"
#include "tr707/core/machine.h"
#include "host/Artwork.h"

namespace tr707 {
std::vector<lemus::ArtworkPlace> artworkPlaces(); // HardwareView.cpp
inline constexpr const char *kJackNames[kChannelCount] = {"BD", "SD", "LT", "MT", "HT", "RIM/COW", "HCP/TAMB", "HH", "CRASH", "RIDE"};
} // namespace tr707

class TR707Processor : public LemusStandInProcessor
{
public:
    // src/packages/lemus-tr707/machine.ts, through the engine's own list
    enum Value {
#define P(id, name, min, max, def, continuous) v_##id,
#include "../../../../lemus-wasm/src/machines/tr707_params.inc"
#undef P
        vCount
    };
    // From the page (LemusDrumPanel.tsx): the song's tempo while it clocks the unit, a flag per ROM file, then lemus_levels
    enum Reading { rBpm, rRoms, rLcd = rRoms + 5, rDots, rTriangles = rDots + 16, rTracks, rText, rDigits, rSource = rDigits + 3, rSyncing, rCount };

    // Upstream's, as the view reads it (PluginProcessor.h)
    struct Display
    {
        tr707::LcdMarks lcd;
        bool lcdOn = true;
        std::array<bool, tr707::kLedCount> leds{};
        int cartLed = 0;
        bool cartIn = false;
        std::array<bool, tr707::kKeyCount> keys{};
        bool footswitch = false;
        bool running = false;
        int syncSource = 0x10;
        bool syncing = false;
    };
    static constexpr const char *kTempoId = "tempo", *kAccentId = "accent", *kVolumeId = "volume", *kSyncId = "sync";
    static constexpr const char *kTm1Id = "tm1", *kTm2Id = "tm2", *kTm3Id = "tm3", *kResonatorId = "resonator";
    static juce::String levelId(int channel);
    static constexpr double kTm1Default = tr707::Board::kTm1Default, kTm2Default = tr707::Board::kTm2Default,
                            kTm3Default = tr707::Board::kTm3Default, kResonatorDefault = 1.0;
    static constexpr double kResonatorMin = 0.995, kResonatorMax = 1.005;
    static constexpr float kSharpPxPerMm = 12.8f;

    TR707Processor();

    const juce::String getName() const override { return "TR-707"; }
    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    bool romLoaded() const;
    bool voiceMode() const { return !m_rom; }
    void setKey(int key, bool down);
    void setCartridge(bool in);
    void setFootswitch(bool down);
    bool powered() const { return m_power; }
    void setPowered(bool on);
    bool synced() const { return m_params.getRawParameterValue(kSyncId)->load() >= 0.5f; }
    bool standalone() const { return false; }
    bool outputOn(int) const { return false; } // one output here: a cable leads nowhere
    void setCable(int channel, bool in);
    bool cable(int channel) const { return m_cables[size_t(channel)]; }
    Display display() const;

    float value(int index) const;
    void setFromPage(int index, float value);
    void setLamps(int bits) { m_lamps = uint32_t(bits); }
    void setRom(bool loaded) { m_rom = loaded; }
    void setReading(int index, float value) { if (index >= 0 && index < rCount) m_readings[size_t(index)] = value; }

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout layout();
    void parameterMoved(int index) override;
    int reading(int index) const { return juce::roundToInt(m_readings[size_t(index)]); }

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    std::array<bool, tr707::kKeyCount> m_keys{};
    std::array<bool, tr707::kChannelCount> m_cables{};
    std::array<float, rCount> m_readings{};
    bool m_rom = false, m_power = true, m_cart = false, m_foot = false;
    uint32_t m_lamps = 0;
};
