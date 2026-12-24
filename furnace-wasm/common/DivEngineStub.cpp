/**
 * DivEngineStub.cpp - Implementation of stubbed DivEngine methods
 *
 * Provides instrument/wavetable/sample storage that the WASM wrapper
 * populates via exported functions. Dispatches call parent->getIns(),
 * parent->getWave(), parent->getSample() to access this data.
 */

#include "furnace_preempt.h"
#include "instrument.h"
#include "wavetable.h"
// DivSample is defined in furnace_preempt.h

// Storage for instruments, wavetables, and samples
static std::vector<DivInstrument*> g_instruments;
static std::vector<DivWavetable*> g_wavetables;
static std::vector<DivSample*> g_samples;

// Callback for when an instrument is set (for macro syncing)
typedef void (*InstrumentSetCallback)(int index, DivInstrument* ins);
static InstrumentSetCallback g_instrumentSetCallback = nullptr;

void engine_register_instrument_callback(InstrumentSetCallback cb) {
  g_instrumentSetCallback = cb;
}

// Default fallback instrument
static DivInstrument g_defaultIns;

DivInstrument* DivEngine::getIns(int index, int fallbackType) {
  if (insInRom) {
    return (index >= 0 && index < (int)song.ins.size()) ? song.ins[index] : &g_defaultIns;
  }
  if (index >= 0 && index < (int)g_instruments.size() && g_instruments[index]) {
    return g_instruments[index];
  }
  return &g_defaultIns;
}

DivWavetable* DivEngine::getWave(int index) {
  if (index >= 0 && index < (int)g_wavetables.size() && g_wavetables[index]) {
    return g_wavetables[index];
  }
  // Return a default wavetable
  static DivWavetable defaultWave;
  return &defaultWave;
}

DivSample* DivEngine::getSample(int index) {
  if (index >= 0 && index < (int)g_samples.size() && g_samples[index]) {
    return g_samples[index];
  }
  static DivSample defaultSample;
  return &defaultSample;
}

// Functions called by the WASM wrapper to populate storage
extern "C" {

void engine_register_instrument_set_callback(void (*cb)(int, DivInstrument*)) {
  g_instrumentSetCallback = cb;
}

void engine_set_instrument(int index, DivInstrument* ins) {
  if (index < 0) return;
  if (index >= (int)g_instruments.size()) {
    g_instruments.resize(index + 1, nullptr);
  }
  delete g_instruments[index];
  g_instruments[index] = ins;
  
  // Notify callback (used for macro syncing)
  if (g_instrumentSetCallback) {
    g_instrumentSetCallback(index, ins);
  }
}

void engine_set_wavetable(int index, DivWavetable* wave) {
  if (index < 0) return;
  if (index >= (int)g_wavetables.size()) {
    g_wavetables.resize(index + 1, nullptr);
  }
  delete g_wavetables[index];
  g_wavetables[index] = wave;
}

void engine_set_sample(int index, DivSample* sample) {
  if (index < 0) return;
  if (index >= (int)g_samples.size()) {
    g_samples.resize(index + 1, nullptr);
  }
  delete g_samples[index];
  g_samples[index] = sample;
}

// The lists end at `count`: the song has no wavetable / sample from there on.
void engine_trim_wavetables(int count) {
  while ((int)g_wavetables.size() > count) {
    delete g_wavetables.back();
    g_wavetables.pop_back();
  }
}

void engine_trim_samples(int count) {
  while ((int)g_samples.size() > count) {
    delete g_samples.back();
    g_samples.pop_back();
  }
}

void engine_clear_all() {
  for (auto* ins : g_instruments) delete ins;
  for (auto* wave : g_wavetables) delete wave;
  for (auto* sample : g_samples) delete sample;
  g_instruments.clear();
  g_wavetables.clear();
  g_samples.clear();
}

} // extern "C"

// Include brrUtils for BRR encoding
extern "C" {
#include "../../third-party/furnace-master/src/engine/brrUtils.h"
}

// DivSample::render — encode PCM (data16) to chip-native formats.
// Currently implements BRR encoding for SNES/SPC700.
void DivSample::render(unsigned int formatMask) {
  // If depth is already BRR, nothing to encode (dataBRR is already populated by set_sample)
  if (depth == DIV_SAMPLE_DEPTH_BRR) return;

  // Only encode to BRR if we have 16-bit PCM data (depth=16) and enough samples
  if (depth == DIV_SAMPLE_DEPTH_16BIT && data16 && samples > 0) {
    if (dataBRR == nullptr) {
      if (!initBRR(samples)) return;
    }
    int sampleCount = loop ? loopEnd : (int)samples;
    if (sampleCount <= 0 || sampleCount > (int)samples) sampleCount = (int)samples;
    brrEncode(data16, dataBRR, sampleCount, loop ? loopStart : -1, brrEmphasis, brrNoFilter);
  }
}
