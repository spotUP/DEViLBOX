/*
 * PluginProcessor.h — stands in for upstream's machines/drumulator/plugin/PluginProcessor.h, which HardwareView.cpp and
 * HardwareService.cpp include by this name. Same class name and the members the view calls; the sound is the worklet's.
 */
#pragma once

#include "LemusMachine.h"
#include "drumulator/core/machine.h"
#include "host/Artwork.h"

class DrumulatorProcessor : public LemusStandInProcessor
{
public:
    // src/packages/lemus-drumulator/machine.ts, through the engine's own list
    enum Value {
#define P(id, name, min, max, def, continuous) v_##id,
#include "../../../../lemus-wasm/src/machines/drumulator_params.inc"
#undef P
        vCount
    };
    static constexpr int kPanelKeys = vCount - v_key_play_a;
    // From the page (LemusDrumPanel.tsx): the song's tempo while it clocks the unit, a flag per ROM file, then lemus_levels
    enum Reading { rBpm, rRoms, rDigits = rRoms + 5, rCount = rDigits + 4 };

    // Upstream's, as the view reads it (PluginProcessor.h)
    static constexpr const char *kJackNames[drumulator::kJacks] = {"LO TOM", "H/M TOMS", "CLAVE/COWB", "CLAP", "RIDE",
                                                                    "HATS", "SNARE/RIM", "BASS", "MET/TRIG"};
    struct Display
    {
        drumulator::Machine::Display lights;
        std::array<bool, drumulator::kKeyCount> keys{};
        bool midiMode = false;
    };
    static constexpr const char *kMixId = "mix", *kClickId = "metronome", *kSliderId = "slider", *kSyncId = "sync";
    static constexpr const char *kRt4Id = "rt4", *kRt3Id = "rt3";
    static constexpr int kProbeRing = 1 << 14;
    static bool standaloneApp() { return false; }

    DrumulatorProcessor();

    const juce::String getName() const override { return "Drumulator"; }
    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    bool romLoaded() const { return m_rom; }
    void setKey(int key, bool down);
    bool powered() const { return m_power; }
    void setPowered(bool on);
    bool synced() const { return m_params.getRawParameterValue(kSyncId)->load() >= 0.5f; }
    bool outputOn(int) const { return false; } // one output here; the unit keeps every sound in MIX OUT anyway
    static double factoryTrim() { return 0.469202557; } // Analog::trimForOscillation(1200), as the table has it
    void setOscJumper(int tom, bool on);
    bool oscJumper(int tom) const { return m_jumpers[size_t(tom & 1)]; }
    // SERVICE's scope has no signal here: the sound is in the worklet
    void setProbe(int) {}
    int probe() const { return -1; }
    void readProbe(float* out, int n) const { std::fill_n(out, n, 0.0f); }
    double sampleRate() const { return 48000; }
    Display display() const;

    float value(int index) const;
    void setFromPage(int index, float value);
    void toggleFoot(int i); // the foot switches, which upstream's rear only draws the jacks of
    bool foot(int i) const { return m_feet[size_t(i)]; }
    void setLamps(int bits) { m_lamps = uint32_t(bits); }
    void setRom(bool loaded) { m_rom = loaded; }
    void setReading(int index, float value) { if (index >= 0 && index < rCount) m_readings[size_t(index)] = value; }

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout layout();
    void parameterMoved(int index) override;

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    std::array<bool, drumulator::kKeyCount> m_keys{};
    std::array<bool, 2> m_jumpers{}, m_feet{};
    std::array<float, rCount> m_readings{};
    bool m_rom = false, m_power = true;
    uint32_t m_lamps = 0;
};
