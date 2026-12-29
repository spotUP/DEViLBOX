/*
 * PluginProcessor.h — stands in for upstream's machines/sh101/plugin/PluginProcessor.h, which HardwareView.cpp
 * includes by this name. Same class name and the members the view calls; no CPU, no circuit, no sound, no files.
 */
#pragma once

#include "LemusMachine.h"
#include "sh101/core/machine.h"
#include "sh101/core/voice.h"
#include "host/Artwork.h"

class SH101Processor : public LemusStandInProcessor
{
public:
    static constexpr int kPanelParams = 30; // upstream's parameters in the table's order; its last two are vSync and vSyncClock
    // src/engine/lemus/sh101.ts, SH101_PARAMS
    enum Value { vBender = kPanelParams, vModPush, vHoldPedal, vPower, vFirstButton,
                 vSync = vFirstButton + int(sh101::Machine::Button::Count), vSyncClock, vCount };
    enum Reading { rBpm }; // from the page: the song's tempo while it clocks the unit, else 0

    // Upstream's, as the view reads it
    struct Snapshot
    {
        std::array<float, size_t(sh101::Machine::Led::Count)> leds{};
        std::array<bool, sh101::Machine::kKeys> keys{};
        sh101::CpuLines lines;
        sh101::Voice::Probe probe;
        float lfo = 0;
        bool clock = false;
        bool synced = false;
        double bpm = 120;
        double bend = 0, modPush = 0;
        float peak = 0;
        bool powered = true;
        bool muted = false;
    };

    // Upstream's parameter IDs (PluginProcessor.h lines 131-146)
    struct Id {
        static constexpr const char *lfoRate = "lfoRate", *lfoWave = "lfoWave";
        static constexpr const char *vcoMod = "vcoMod", *range = "range", *pulseWidth = "pulseWidth", *pwmSource = "pwmSource";
        static constexpr const char *pulseLevel = "pulseLevel", *sawLevel = "sawLevel", *subLevel = "subLevel",
                                    *noiseLevel = "noiseLevel", *subMode = "subMode";
        static constexpr const char *vcfFreq = "vcfFreq", *vcfRes = "vcfRes", *vcfEnv = "vcfEnv", *vcfMod = "vcfMod",
                                    *vcfKybd = "vcfKybd";
        static constexpr const char *vcaMode = "vcaMode";
        static constexpr const char *attack = "attack", *decay = "decay", *sustain = "sustain", *release = "release",
                                    *trigger = "trigger";
        static constexpr const char *volume = "volume", *tune = "tune", *portamento = "portamento",
                                    *portaMode = "portaMode", *bendVco = "bendVco", *bendVcf = "bendVcf",
                                    *lfoModDepth = "lfoModDepth";
        static constexpr const char *transpose = "transpose";
        static constexpr const char *sync = "sync", *clockDiv = "clockDiv";
    };

    SH101Processor();

    juce::AudioProcessorValueTreeState& params() { return m_params; }
    const lemus::Artwork& artwork() const { return m_artwork; } // empty: the panel draws no brand marks
    bool romLoaded() const { return m_rom; }
    bool standalone() const { return false; } // the song is the host: the bar has SYNC
    bool powered() const { return m_powered; }
    void setPower(bool on);

    void setKey(int key, bool down); // 0 = F3 .. 31 = C6
    void setButton(sh101::Machine::Button b, bool down);
    void setBender(double bend);
    void setModPush(double push);
    Snapshot snapshot() const;

    float value(int index) const;
    void setFromPage(int index, float value);
    void setLamps(int bits) { m_lamps = bits; }
    void setRom(bool loaded) { m_rom = loaded; }
    void setReading(int index, float value) { if (index == rBpm) m_bpm = value; }

private:
    static constexpr int kLowestNote = 53; // upstream core/voice_keys.h: key 0 is F3
    static constexpr int kTune = 23;       // the one knob printed from its centre: -5 to 5 in the table
    static juce::AudioProcessorValueTreeState::ParameterLayout createLayout();
    void parameterMoved(int index) override;
    bool isChoice(int index) const;

    lemus::Artwork m_artwork;
    juce::AudioProcessorValueTreeState m_params;
    bool m_rom = false, m_powered = true, m_pedal = false;
    int m_lamps = 0;
    float m_bpm = 0;
    double m_bend = 0, m_push = 0;
    std::array<bool, sh101::Machine::kKeys> m_pressed{};
    std::array<bool, size_t(sh101::Machine::Button::Count)> m_buttons{};
};
