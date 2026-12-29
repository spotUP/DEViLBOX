/*
 * PluginProcessor.h — stands in for upstream's machines/tb303/plugin/PluginProcessor.h, which HardwareView.cpp and
 * HardwareService.cpp include by this name. Same class name and the members the view calls; the sound is the worklet's.
 *
 * SERVICE's scope, counter and meter show signals from inside the circuit, which the worklet does not send. While SERVICE is
 * open, the same voice board (upstream's core, on the same settings) runs here for them, unheard, on the notes the worklet reports.
 */
#pragma once

#include "LemusMachine.h"
#include "tb303/core/machine.h"
#include "tb303/core/tempoclock.h"
#include "tb303/core/trims.h"
#include "tb303/core/units.h"
#include "tb303/core/voice.h"
#include "host/Artwork.h"

class TB303Processor : public LemusStandInProcessor
{
public:
    // src/engine/lemus/tb303.ts, TB303_PARAMS
    enum Value { vTuning, vCutoff, vResonance, vEnvMod, vDecay, vAccent, vVolume, vWaveform, vUnit, vFullCutoff, vTm3, vTm4, vTm5,
                 vTm6, vTm1, vTm2, vTempo, vMode, vTrack, vRun, vSync, vFirstKey, vCount = vFirstKey + int(tb303::Machine::Key::Count) };
    enum Reading { rBpm }; // from the page: the song's tempo while it clocks the unit, else 0

    // Upstream's, as the view reads it (PluginProcessor.h lines 32, 85, 93-117, 125, 134, 146-152)
    static constexpr int kModelVersion = tb303::kLatestModel;
    struct Snapshot
    {
        std::array<float, size_t(tb303::Machine::Led::Count)> leds{};
        bool running = false;
        bool synced = false;
        bool powered = true;
        double bpm = 120;
        tb303::CpuLines lines;
        tb303::Voice::Probe probe;
        double cvRef = 1;
        double rate = 44100;
    };
    static constexpr const char* kTrimIds[6] = {"tm1", "tm2", "tm3", "tm4", "tm5", "tm6"};
    static constexpr const char* kModeId = "mode";
    static constexpr const char* kTrackId = "track";
    enum ScopeChannel { ScopeS1, ScopeTp6, ScopeTp1, ScopeTp2, kScopeChannels };
    static constexpr int kScopeFrames = 1 << 15;

    TB303Processor();

    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    bool romLoaded() const { return m_rom; }
    void setKey(tb303::Machine::Key k, bool down);
    void toggleRun();
    Snapshot snapshot() const;
    tb303::trims::Trims trims() const;
    bool trimAtFactory(int i) const;
    static tb303::trims::Trims trimDefaults(int model = kModelVersion);
    tb303::Unit unit() const;
    int modelVersion() const { return tb303::unitModel(unit()); }
    void chooseUnit(tb303::Unit u);
    static std::array<double, 4> unitTrims(tb303::Unit u);
    static double tempoBpm(double knob, double rScale = 1);
    static juce::String hzText(double hz);
    void setScopeOn(bool on);
    uint32_t scopeWritten() const { return m_scopeWrite; }
    void readScope(int channel, float* dst, int n, uint32_t end) const;

    float value(int index) const;
    void setFromPage(int index, float value);
    void setLamps(int bits);
    void setRom(bool loaded) { m_rom = loaded; }
    void setReading(int index, float value) { if (index == rBpm) m_bpm = value; }
    void runBench(); // once a frame

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout createLayout();
    void parameterMoved(int index) override;
    float raw(const char* id) const { return m_params.getRawParameterValue(id)->load(); }

    // The unit on the service bench: what SERVICE's instruments hang on
    struct Bench
    {
        tb303::Voice voice;
        tb303::TempoClock clock;
        std::array<std::vector<float>, kScopeChannels> scope;
        std::vector<float> settings; // as they were last given to the voice
        double last = 0; // ms
        double irq = 0;  // the scan clock's phase, seconds
    };
    static constexpr double kBenchRate = 44100;

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    std::unique_ptr<Bench> m_bench;
    uint32_t m_scopeWrite = 0;
    tb303::CpuLines m_lines; // what plays, from the worklet
    unsigned m_triggers = 0;
    std::array<bool, size_t(tb303::Machine::Key::Count)> m_keys{};
    bool m_rom = false, m_run = false;
    int m_lamps = 0;
    float m_bpm = 0;
};
