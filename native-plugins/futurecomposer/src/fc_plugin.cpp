// DEViLBOX Future Composer instrument plugin (CLAP). Thin adapter: MIDI notes -> 4 fc_synth.c voices
// (the replayer's own voice: vol/freq macros + waves ticked at 50 Hz on the plugin sample clock,
// Paula-period step at the host rate). The instrument comes from a .fc module via fc_instrument_blob().
#include <clap/clap.h>

#include <atomic>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iterator>
#include <mutex>
#include <vector>

#include "fc_synth.h"
// futurecomposer.c is built with fc_render=fc_song_render: both cores name their render fc_render.
#define fc_render fc_song_render
#include "futurecomposer.h"
#undef fc_render
#include "default_module.h"

namespace {

constexpr int kVoices = 4;            // Paula has four channels
constexpr clap_id kParamInstrument = 0;
constexpr int kMaxInstrument = 63;
constexpr uint32_t kStateMagic = 0x31504346;  // "FCP1"

const char* const kFeatures[] = {CLAP_PLUGIN_FEATURE_INSTRUMENT, CLAP_PLUGIN_FEATURE_SYNTHESIZER, nullptr};

const clap_plugin_descriptor kDesc = {
  CLAP_VERSION_INIT, "net.uprough.devilbox.futurecomposer", "DEViLBOX Future Composer", "Up Rough",
  "https://devilbox.uprough.net", "", "", "0.1.0", "Future Composer instruments from a .fc module", kFeatures,
};

struct Voice { int handle = -1; int key = -1; int channel = -1; uint64_t age = 0; };

struct Plugin {
  clap_plugin plugin{};
  const clap_host* host = nullptr;
  void* ctx = nullptr;                 // fc_init context, one per activation (sample rate)
  Voice voices[kVoices];
  uint64_t noteCounter = 0;
  std::vector<uint8_t> module;         // .fc bytes; saved in the state chunk
  int instrument = 0;
  std::atomic<bool> reload{true};
  std::mutex lock;                     // state load (main thread) vs process (audio thread)
  std::vector<float> tmpL, tmpR;
};

Plugin* self(const clap_plugin* p) { return static_cast<Plugin*>(p->plugin_data); }

// shortcut: fc_load_instrument mallocs on the audio thread; fine for a prototype, move to main thread + swap before shipping.
void loadInstrument(Plugin* s) {
  if (!s->ctx) return;
  FcModule* m = fc_create(s->module.data(), s->module.size(), 44100.0f);
  if (!m) return;
  int count = fc_get_instrument_count(m);
  int inst = s->instrument < count ? s->instrument : count - 1;
  std::vector<uint8_t> blob(1 << 20);
  size_t n = inst >= 0 ? fc_instrument_blob(m, inst, blob.data(), blob.size()) : 0;
  fc_destroy(m);
  for (Voice& v : s->voices) {
    if (n) fc_load_instrument(s->ctx, v.handle, blob.data(), (int)n);
    v.key = -1;
  }
}

bool init(const clap_plugin*) { return true; }

void destroy(const clap_plugin* p) { delete self(p); }

bool activate(const clap_plugin* p, double rate, uint32_t, uint32_t maxFrames) {
  Plugin* s = self(p);
  s->ctx = fc_init((int)rate);
  if (!s->ctx) return false;
  for (Voice& v : s->voices) v.handle = fc_create_player(s->ctx);
  s->tmpL.resize(maxFrames);
  s->tmpR.resize(maxFrames);
  s->reload = true;
  return true;
}

void deactivate(const clap_plugin* p) {
  Plugin* s = self(p);
  fc_dispose(s->ctx);
  s->ctx = nullptr;
}

bool startProcessing(const clap_plugin*) { return true; }
void stopProcessing(const clap_plugin*) {}
void reset(const clap_plugin* p) {
  Plugin* s = self(p);
  for (Voice& v : s->voices) { if (s->ctx) fc_note_off(s->ctx, v.handle); v.key = -1; }
}

void noteOn(Plugin* s, int key, int channel, int vel) {
  Voice* pick = nullptr;
  for (Voice& v : s->voices) if (v.key < 0 && (!pick || v.age < pick->age)) pick = &v;
  if (!pick) for (Voice& v : s->voices) if (!pick || v.age < pick->age) pick = &v;  // steal the oldest
  pick->key = key; pick->channel = channel; pick->age = ++s->noteCounter;
  fc_note_on(s->ctx, pick->handle, key, vel);
}

void noteOff(Plugin* s, int key, int channel) {
  for (Voice& v : s->voices)
    if (v.key == key && (channel < 0 || v.channel == channel)) { fc_note_off(s->ctx, v.handle); v.key = -1; }
}

void handleEvent(Plugin* s, const clap_event_header* e) {
  if (e->space_id != CLAP_CORE_EVENT_SPACE_ID) return;
  switch (e->type) {
    case CLAP_EVENT_NOTE_ON: { auto* n = (const clap_event_note*)e; noteOn(s, n->key, n->channel, (int)(n->velocity * 127)); break; }
    case CLAP_EVENT_NOTE_OFF: { auto* n = (const clap_event_note*)e; noteOff(s, n->key, n->channel); break; }
    case CLAP_EVENT_MIDI: {
      auto* m = (const clap_event_midi*)e;
      int st = m->data[0] & 0xf0, ch = m->data[0] & 0x0f;
      if (st == 0x90 && m->data[2]) noteOn(s, m->data[1], ch, m->data[2]);
      else if (st == 0x80 || st == 0x90) noteOff(s, m->data[1], ch);
      break;
    }
    case CLAP_EVENT_PARAM_VALUE: {
      auto* pv = (const clap_event_param_value*)e;
      if (pv->param_id == kParamInstrument) { s->instrument = (int)pv->value; s->reload = true; }
      break;
    }
  }
}

void render(Plugin* s, float* L, float* R, uint32_t from, uint32_t to) {
  uint32_t n = to - from;
  if (!n) return;
  for (Voice& v : s->voices) {
    fc_render(s->ctx, v.handle, s->tmpL.data(), s->tmpR.data(), (int)n);
    for (uint32_t i = 0; i < n; i++) { L[from + i] += s->tmpL[i]; R[from + i] += s->tmpR[i]; }
  }
}

clap_process_status process(const clap_plugin* p, const clap_process* pr) {
  Plugin* s = self(p);
  float* L = pr->audio_outputs[0].data32[0];
  float* R = pr->audio_outputs[0].data32[1];
  std::memset(L, 0, pr->frames_count * sizeof(float));
  std::memset(R, 0, pr->frames_count * sizeof(float));
  std::unique_lock<std::mutex> guard(s->lock, std::try_to_lock);
  if (!guard.owns_lock()) return CLAP_PROCESS_CONTINUE;  // state is being replaced: one silent block

  uint32_t count = pr->in_events->size(pr->in_events), at = 0;
  for (uint32_t i = 0; i < count; i++) {
    const clap_event_header* e = pr->in_events->get(pr->in_events, i);
    uint32_t t = e->time < pr->frames_count ? e->time : pr->frames_count;
    render(s, L, R, at, t);
    at = t;
    handleEvent(s, e);
    if (s->reload.exchange(false)) loadInstrument(s);
  }
  if (s->reload.exchange(false)) loadInstrument(s);
  render(s, L, R, at, pr->frames_count);
  return CLAP_PROCESS_CONTINUE;
}

// --- extensions ---------------------------------------------------------------------------------------------

uint32_t audioPortsCount(const clap_plugin*, bool isInput) { return isInput ? 0 : 1; }
bool audioPortsGet(const clap_plugin*, uint32_t index, bool isInput, clap_audio_port_info* info) {
  if (isInput || index) return false;
  info->id = 0;
  std::strcpy(info->name, "Output");
  info->flags = CLAP_AUDIO_PORT_IS_MAIN;
  info->channel_count = 2;
  info->port_type = CLAP_PORT_STEREO;
  info->in_place_pair = CLAP_INVALID_ID;
  return true;
}
const clap_plugin_audio_ports kAudioPorts = {audioPortsCount, audioPortsGet};

uint32_t notePortsCount(const clap_plugin*, bool isInput) { return isInput ? 1 : 0; }
bool notePortsGet(const clap_plugin*, uint32_t index, bool isInput, clap_note_port_info* info) {
  if (!isInput || index) return false;
  info->id = 0;
  info->supported_dialects = CLAP_NOTE_DIALECT_CLAP | CLAP_NOTE_DIALECT_MIDI;
  info->preferred_dialect = CLAP_NOTE_DIALECT_CLAP;
  std::strcpy(info->name, "Notes");
  return true;
}
const clap_plugin_note_ports kNotePorts = {notePortsCount, notePortsGet};

uint32_t paramsCount(const clap_plugin*) { return 1; }
bool paramsInfo(const clap_plugin*, uint32_t index, clap_param_info* info) {
  if (index) return false;
  std::memset(info, 0, sizeof(*info));
  info->id = kParamInstrument;
  info->flags = CLAP_PARAM_IS_STEPPED | CLAP_PARAM_IS_AUTOMATABLE;
  std::strcpy(info->name, "Instrument");
  info->min_value = 0;
  info->max_value = kMaxInstrument;
  info->default_value = 0;
  return true;
}
bool paramsValue(const clap_plugin* p, clap_id id, double* value) {
  if (id != kParamInstrument) return false;
  *value = self(p)->instrument;
  return true;
}
bool paramsValueToText(const clap_plugin*, clap_id, double value, char* out, uint32_t size) {
  std::snprintf(out, size, "%d", (int)value + 1);  // FC editors number instruments from 1
  return true;
}
bool paramsTextToValue(const clap_plugin*, clap_id, const char* text, double* value) {
  *value = std::atoi(text) - 1;
  return true;
}
void paramsFlush(const clap_plugin* p, const clap_input_events* in, const clap_output_events*) {
  Plugin* s = self(p);
  for (uint32_t i = 0; i < in->size(in); i++) {
    auto* e = in->get(in, i);
    if (e->type == CLAP_EVENT_PARAM_VALUE && e->space_id == CLAP_CORE_EVENT_SPACE_ID) handleEvent(s, e);
  }
}
const clap_plugin_params kParams = {paramsCount, paramsInfo, paramsValue, paramsValueToText, paramsTextToValue, paramsFlush};

// State chunk: magic, instrument, module length, module bytes. The song travels with the project.
bool writeAll(const clap_ostream* os, const void* data, uint32_t size) {
  auto* b = static_cast<const uint8_t*>(data);
  while (size) { int64_t w = os->write(os, b, size); if (w <= 0) return false; b += w; size -= (uint32_t)w; }
  return true;
}
bool readAll(const clap_istream* is, void* data, uint32_t size) {
  auto* b = static_cast<uint8_t*>(data);
  while (size) { int64_t r = is->read(is, b, size); if (r <= 0) return false; b += r; size -= (uint32_t)r; }
  return true;
}
bool stateSave(const clap_plugin* p, const clap_ostream* os) {
  Plugin* s = self(p);
  uint32_t hdr[3] = {kStateMagic, (uint32_t)s->instrument, (uint32_t)s->module.size()};
  return writeAll(os, hdr, sizeof hdr) && writeAll(os, s->module.data(), hdr[2]);
}
bool stateLoad(const clap_plugin* p, const clap_istream* is) {
  Plugin* s = self(p);
  uint32_t hdr[3];
  if (!readAll(is, hdr, sizeof hdr) || hdr[0] != kStateMagic || hdr[2] > (16u << 20)) return false;
  std::vector<uint8_t> bytes(hdr[2]);
  if (!readAll(is, bytes.data(), hdr[2])) return false;
  FcModule* check = fc_create(bytes.data(), bytes.size(), 44100.0f);  // reject what the loader rejects
  if (!check) return false;
  fc_destroy(check);
  std::lock_guard<std::mutex> guard(s->lock);
  s->module.swap(bytes);
  s->instrument = (int)hdr[1] > kMaxInstrument ? kMaxInstrument : (int)hdr[1];
  s->reload = true;
  return true;
}
const clap_plugin_state kState = {stateSave, stateLoad};

const void* getExtension(const clap_plugin*, const char* id) {
  if (!std::strcmp(id, CLAP_EXT_AUDIO_PORTS)) return &kAudioPorts;
  if (!std::strcmp(id, CLAP_EXT_NOTE_PORTS)) return &kNotePorts;
  if (!std::strcmp(id, CLAP_EXT_PARAMS)) return &kParams;
  if (!std::strcmp(id, CLAP_EXT_STATE)) return &kState;
  return nullptr;
}
void onMainThread(const clap_plugin*) {}

const clap_plugin* createPlugin(const clap_plugin_factory*, const clap_host* host, const char* id) {
  if (std::strcmp(id, kDesc.id)) return nullptr;
  auto* s = new Plugin();
  s->host = host;
  s->module.assign(kDefaultModule, kDefaultModule + sizeof kDefaultModule);
  // No GUI: FC_PLUGIN_MODULE=/path/song.fc picks another module; the state chunk keeps it afterwards.
  if (const char* path = std::getenv("FC_PLUGIN_MODULE")) {
    std::ifstream f(path, std::ios::binary);
    std::vector<uint8_t> bytes((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
    if (FcModule* m = fc_create(bytes.data(), bytes.size(), 44100.0f)) { fc_destroy(m); s->module.swap(bytes); }
  }
  s->plugin = {&kDesc, s, init, destroy, activate, deactivate, startProcessing, stopProcessing, reset, process,
               getExtension, onMainThread};
  return &s->plugin;
}

uint32_t factoryCount(const clap_plugin_factory*) { return 1; }
const clap_plugin_descriptor* factoryDesc(const clap_plugin_factory*, uint32_t i) { return i ? nullptr : &kDesc; }
const clap_plugin_factory kFactory = {factoryCount, factoryDesc, createPlugin};

}  // namespace

extern "C" {
bool fcplug_init(const char*) { return true; }
void fcplug_deinit() {}
const void* fcplug_get_factory(const char* id) {
  return std::strcmp(id, CLAP_PLUGIN_FACTORY_ID) ? nullptr : &kFactory;
}
}
