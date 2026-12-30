/*
 * PluginProcessor.h — stands in for upstream's machines/sp12/plugin/PluginProcessor.h, which HardwareView.cpp includes by this
 * name. Same class name and the members the view calls; the sound is the worklet's.
 */
#pragma once

#include "LemusLcd.h"
#include "LemusMachine.h"
#include "sp12/core/unit.h"
#include "host/Artwork.h"

class SP12Processor : public LemusStandInProcessor
{
public:
    // src/packages/lemus-sp12/machine.ts, through the engine's own list
    enum Value {
#define P(id, name, min, max, def, continuous) v_##id,
#include "../../../../lemus-wasm/src/machines/sp12_params.inc"
#undef P
        vCount
    };
    static constexpr int kPanelKeys = vCount - v_key_set_up, kMatrixKeys = 40;
    // From the page (LemusDrumPanel.tsx): the song's tempo while it clocks the unit, a flag per ROM file, then lemus_levels
    enum Reading { rBpm, rRoms, rDisplay = rRoms + 10 };

    // Upstream's, as the view reads it (PluginProcessor.h)
    struct Display
    {
        uint8_t text[2][16]{};
        uint8_t cgram[64]{};
        bool on = false;
        int cursor = -1;
        uint8_t leds8C = 0xff, leds90 = 0xff;
        bool syncMidi = false;
    };
    static juce::String sliderId(int n) { return "slider" + juce::String(n + 1); }
    static constexpr const char* kSyncId = "sync";
    static constexpr int kOutputJacks = 9;

    SP12Processor();

    const juce::String getName() const override { return "SP-12"; }
    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    bool romLoaded() const;
    const std::vector<uint8_t>& lcdFont() const { return m_lcd.font(); }
    bool voiceMode() const { return !m_rom; }
    bool booted() const { return m_rom && m_power; }
    bool synced() const { return m_params.getRawParameterValue(kSyncId)->load() >= 0.5f; }
    void setSync(bool on) { m_params.getParameter(kSyncId)->setValueNotifyingHost(on ? 1.0f : 0.0f); }
    bool powered() const { return m_power; }
    void setPowered(bool on);
    void setKey(int matrix, bool down);
    void setPad(int pad, bool down, float) { setKey(sp12::Unit::kPadKeys[pad], down); }
    void setFootswitch(int n, bool closed);
    Display display() const { return m_display; }
    bool outputOn(int) const { return false; } // one output here: a cable takes its channel out of the mix and nowhere else
    void setCable(int jack, bool in);
    bool cable(int jack) const { return m_cables[size_t(jack)]; }
    // The SAMPLE input has no signal here: an instrument has no audio input
    bool sampleInputPlugged() const { return false; }
    bool standalone() const { return false; }
    bool standaloneInputOn() const { return false; }
    void setStandaloneInput(bool) {}
    const juce::String& standaloneInputError() const { return m_none; }

    float value(int index) const;
    void setFromPage(int index, float value);
    void setLamps(int bits);
    void setRom(bool loaded) { m_rom = loaded; }
    void setReading(int index, float value);
    void showDots(); // before the view looks at the display

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout layout();
    void parameterMoved(int index) override;

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    std::array<bool, kMatrixKeys> m_keys{};
    std::array<bool, 3> m_feet{};
    std::array<bool, kOutputJacks> m_cables{};
    std::array<bool, 10> m_roms{};
    LemusLcd<2, 16> m_lcd;
    Display m_display;
    juce::String m_none;
    bool m_rom = false, m_power = true;
};
