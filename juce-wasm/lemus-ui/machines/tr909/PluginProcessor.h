/*
 * PluginProcessor.h — stands in for upstream's machines/tr909/plugin/PluginProcessor.h, which HardwareView.cpp and
 * HardwareService.cpp include by this name. Same class name and the members the view calls; the sound is the worklet's.
 *
 * SERVICE's scope shows signals from inside the circuits, which the worklet does not have (its hits are rendered ahead). While
 * a probe is on, the same voicing board (upstream's core, on the same settings) runs here for it, unheard, on the strikes the
 * worklet reports, each as loud as a plain step.
 */
#pragma once

#include "LemusMachine.h"
#include "tr909/core/machine.h"
#include "tr909/core/revisions.h"
#include "tr909/core/voiceboard.h"
#include "host/Artwork.h"

class TR909Processor : public LemusStandInProcessor
{
public:
    // src/packages/lemus-tr909/machine.ts, through the engine's own list
    enum Value {
#define P(id, name, min, max, def, continuous) v_##id,
#include "../../../../lemus-wasm/src/machines/tr909_params.inc"
#undef P
        vCount
    };
    // From the page (LemusDrumPanel.tsx): the song's tempo while it clocks the unit, else 0; the five ROM files; lemus_levels
    enum Reading { rBpm, rRoms, rLeds = rRoms + 5, rDigits = rLeds + int(tr909::Machine::Led::Count), rSyncMode = rDigits + 3, rTempo, rCount };

    // Upstream's, as the view reads it (PluginProcessor.h)
    struct Knob
    {
        const char *id, *name;
        float def;
    };
    static const std::vector<Knob>& knobs();
    using Key = tr909::Machine::Key;
    struct Snapshot
    {
        std::array<float, size_t(tr909::Machine::Led::Count)> leds{};
        std::array<int, 3> digits{{15, 15, 15}};
        std::array<float, tr909::kVoices> voices{};
        int syncMode = 0;
        bool synced = false;
        bool running = false;
        bool powered = true;
        int tempo = -1;
    };
    static constexpr int kProbeFrames = 1 << 17;

    TR909Processor();

    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    static bool standalone() { return false; }
    bool romLoaded() const { return m_rom; }
    bool sampleRomLoaded(tr909::Voice v) const;
    void setKey(Key key, bool down);
    Snapshot snapshot() const;
    void setPower(bool on);
    bool powered() const { return m_power; }
    int serial() const { return tr909::kAgeSerial[m_age]; }
    void setSerial(int serial);
    void playNote(int note, int velocity);
    void setCable(tr909::Voice v, bool in);
    bool cable(tr909::Voice v) const { return m_cables[size_t(v)]; }
    bool outputOn(tr909::Voice) const { return false; } // the jacks lead nowhere here: a cable takes the voice out of the mix
    void setProbe(int channel, const juce::String& where);
    juce::String probe(int channel) const { return m_probe[size_t(channel & 1)]; }
    double probeRate() const { return m_bench != nullptr ? m_bench->internalRate() : 96000; }
    uint32_t probeWritten() const { return m_probeWrite; }
    void readProbe(int channel, float* dst, int n, uint32_t end) const;
    static double factoryTm();
    static double tempoBpm(double rotation);
    static double tempoRotation(double bpm);
    static double tempoBpmOf(int value);
    static int noteFor(tr909::Voice v);

    float value(int index) const;
    void setFromPage(int index, float value);
    void setLamps(int bits) { m_struck |= uint32_t(bits) & ~uint32_t(m_lamps); m_lamps = bits; }
    void setRom(bool loaded) { m_rom = loaded; }
    void setReading(int index, float value) { if (index >= 0 && index < rCount) m_readings[size_t(index)] = value; }
    void runBench(); // once a frame

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout createLayout();
    void parameterMoved(int index) override;
    float raw(const char* id) const { return m_params.getRawParameterValue(id)->load(); }
    float reading(int index) const { return m_readings[size_t(index)]; }

    static constexpr double kBenchRate = 48000;
    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    std::unique_ptr<tr909::VoiceBoard> m_bench;
    std::vector<float> m_benchSettings;
    double m_benchLast = 0; // ms
    std::array<juce::String, 2> m_probe;
    std::array<std::vector<float>, 3> m_ring;
    uint32_t m_probeWrite = 0;
    std::array<bool, size_t(Key::Count)> m_keys{};
    std::array<bool, tr909::kVoices> m_cables{};
    bool m_rom = false, m_power = true;
    int m_age = 2, m_lamps = 0;
    uint32_t m_struck = 0; // lamps that lit since the bench ran last
    std::array<float, rCount> m_readings{};
};
