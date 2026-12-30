/*
 * PluginProcessor.h — stands in for upstream's machines/tr606/plugin/PluginProcessor.h, which HardwareView.cpp and
 * HardwareService.cpp include by this name. Same class name and the members the view calls; the sound is the worklet's.
 */
#pragma once

#include "LemusMachine.h"
#include "tr606/core/machine.h"
#include "tr606/core/tempo.h"
#include "tr606/core/voiceboard.h"
#include "tr606/plugin/Service.h"
#include "host/Artwork.h"

class TR606Processor : public LemusStandInProcessor
{
public:
    // src/packages/lemus-tr606/machine.ts, through the engine's own list
    enum Value {
#define P(id, name, min, max, def, continuous) v_##id,
#include "../../../../lemus-wasm/src/machines/tr606_params.inc"
#undef P
        vCount
    };
    enum Reading { rBpm }; // from the page (LemusDrumPanel.tsx): the song's tempo while it clocks the unit, else 0

    // Upstream's, as the view reads it (PluginProcessor.h)
    static bool standaloneApp() { return false; }
    enum Key : int { Step1 = 0, Clear = 16, Function = 17, Group = 18, Tap = 19, RunStop = 20 };
    struct Snapshot
    {
        std::array<float, 16> steps{};
        std::array<float, 2> groups{};
        float run = 0;
        std::array<float, tr606::kSections> sections{};
        bool running = false;
        bool synced = false;
        bool power = true;
        double bpm = 120;
    };
    static constexpr const char* kModeId = "mode";
    static constexpr const char* kInstrumentId = "instrument";
    static constexpr const char* kScaleId = "scale";

    TR606Processor();

    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    bool romLoaded() const { return m_rom; }
    void setKey(int key, bool down);
    Snapshot snapshot() const;
    bool powered() const { return raw("volume") > 0; }
    void setService(const tr606::service::Settings&);
    tr606::service::Settings service() const { return m_service; }
    double trimReading(int trim) const;

    float value(int index) const;
    void setFromPage(int index, float value);
    void setLamps(int bits) { m_lamps = uint32_t(bits); }
    void setRom(bool loaded) { m_rom = loaded; }
    void setReading(int index, float value) { if (index == rBpm) m_bpm = value; }

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout createLayout();
    void parameterMoved(int index) override;
    float raw(const char* id) const { return m_params.getRawParameterValue(id)->load(); }

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    tr606::service::Settings m_service;
    std::array<bool, 20> m_keys{};
    bool m_rom = false, m_run = false;
    uint32_t m_lamps = 0;
    float m_bpm = 0;
    mutable double m_noiseTrim = tr606::service::kTm3Factory, m_noiseRms = 0.130; // TM3's reading and where it was taken
};
