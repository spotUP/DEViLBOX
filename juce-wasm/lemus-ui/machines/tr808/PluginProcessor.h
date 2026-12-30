/*
 * PluginProcessor.h — stands in for upstream's machines/tr808/plugin/PluginProcessor.h, which HardwareView.cpp and
 * HardwareService.cpp include by this name. Same class name and the members the view calls; the sound is the worklet's.
 *
 * SERVICE's scope shows signals from inside the circuits, which the worklet does not have (its hits are rendered ahead). While
 * a probe is on, the same voicing board (upstream's core, on the same settings) runs here for it, unheard, on the strikes the
 * worklet reports.
 */
#pragma once

#include "LemusMachine.h"
#include "tr808/core/machine.h"
#include "tr808/core/revisions.h"
#include "tr808/core/trimmers.h"
#include "tr808/core/voiceboard.h"
#include "host/Artwork.h"

class TR808Processor : public LemusStandInProcessor
{
public:
    // src/packages/lemus-tr808/machine.ts, through the engine's own list
    enum Value {
#define P(id, name, min, max, def, continuous) v_##id,
#include "../../../../lemus-wasm/src/machines/tr808_params.inc"
#undef P
        vCount
    };
    enum Reading { rBpm }; // from the page: the song's tempo while it clocks the unit, else 0

    // Upstream's, as the view reads it (PluginProcessor.h lines 57, 71, 76-88, 114, 131, 144, 167-168)
    static bool standaloneApp() { return false; }
    enum Key : int { Step1 = 0, Clear = 16, StartStop = 17, Tap = 18 };
    struct Snapshot
    {
        std::array<float, 16> steps{};
        std::array<float, size_t(tr808::Machine::Led::Count)> leds{};
        std::array<float, tr808::kVoices> voices{};
        bool running = false;
        bool synced = false;
        bool power = true;
        double bpm = 120;
    };
    static constexpr const char* kTrimIds[tr808::kTrimmers] = {"tm_int", "tm_tempo", "tm_cp", "tm_noise", "tm_cb1", "tm_cb2"};
    static constexpr int kProbeFrames = 1 << 17;
    static constexpr const char* kModeId = "mode";
    static constexpr const char* kInstrumentId = "instrument";

    TR808Processor();

    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    bool romLoaded() const { return m_rom; }
    void setKey(int key, bool down);
    Snapshot snapshot() const;
    void setPower(bool on);
    bool powered() const { return m_power; }
    int serial() const { return m_late ? tr808::kFittedSerial : tr808::kEarlySerial; }
    bool portionChanged() const { return m_late; }
    void setUnit(int serial, bool late, bool retrim = true);
    double unitTrim(int i) const;
    double trimReading(int i, double rotation) const;
    void playNote(int note, int velocity);
    void setCable(tr808::Voice v, bool in);
    bool cable(tr808::Voice v) const { return m_cables[size_t(v)]; }
    bool outputOn(tr808::Voice) const { return false; } // the jacks lead nowhere here: a cable takes the voice out of the mix
    void setProbe(int channel, const juce::String& where);
    juce::String probe(int channel) const { return m_probe[size_t(channel & 1)]; }
    double probeRate() const { return m_bench != nullptr ? m_bench->internalRate() : 96000; }
    uint32_t probeWritten() const { return m_probeWrite; }
    void readProbe(int channel, float* dst, int n, uint32_t end) const;

    float value(int index) const;
    void setFromPage(int index, float value);
    void setLamps(int bits) { m_struck |= uint32_t(bits) & ~uint32_t(m_lamps); m_lamps = bits; }
    void setRom(bool loaded) { m_rom = loaded; }
    void setReading(int index, float value) { if (index == rBpm) m_bpm = value; }
    void runBench(); // once a frame

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout createLayout();
    void parameterMoved(int index) override;
    float raw(const char* id) const { return m_params.getRawParameterValue(id)->load(); }
    double trimValue(int i, float rotation) const;
    tr808::Calibration calibration() const;

    static constexpr double kBenchRate = 48000;
    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    std::unique_ptr<tr808::VoiceBoard> m_bench;
    std::vector<float> m_benchSettings;
    double m_benchLast = 0, m_intAcc = 0; // ms; seconds
    tr808::TempoClock m_clock;
    std::array<juce::String, 2> m_probe;
    std::array<std::vector<float>, 3> m_ring;
    uint32_t m_probeWrite = 0;
    std::array<bool, 19> m_keys{};
    std::array<bool, tr808::kVoices> m_cables{};
    bool m_rom = false, m_run = false, m_power = true, m_late = true;
    int m_lamps = 0;
    uint32_t m_struck = 0; // lamps that lit since the bench ran last
    float m_bpm = 0;
};
