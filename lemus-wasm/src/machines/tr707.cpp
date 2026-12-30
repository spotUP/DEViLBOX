// The TR-707 behind lemus_abi.h. The controls, the keys that set the unit's sync mode, the cables and POWER follow lemus
// machines/tr707/plugin/PluginProcessor.cpp (AGPL-3.0). ROM 0 is the program (16384 bytes): with it the unit's own firmware
// runs, and notes go to its MIDI IN. ROMs 1-4 are the sounds (32768 bytes each): voices 1, voices 2, crash, ride. A sound whose
// ROM is missing is silent.
// Lamps: bits 0-23 the LEDs of the matrix (tr707::Led), 24 and 25 the cartridge's red and green, 26 running.
#include "../lemus_abi.h"
#include "../panel_keys.h"
#include "../song_clock.h"
#include "tr707/core/lcdmap.h"
#include "tr707/core/machine.h"

#include <algorithm>
#include <cmath>
#include <memory>

using namespace tr707;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "tr707_params.inc"
#undef P
	kNumParams
};
struct ParamDef {
	const char *name;
	float min, max, def;
	int continuous;
};
constexpr ParamDef kParams[] = {
#define P(id, name, min, max, def, continuous) {name, min, max, def, continuous},
#include "tr707_params.inc"
#undef P
};
static_assert(kNumParams == key_1 + kKeyCount, "the keys are the last parameters");

constexpr size_t kSizes[] = {kProgramSize, kVoiceRomSize / 2, kVoiceRomSize / 2, kCymbalRomSize, kCymbalRomSize};
constexpr int kRoms = int(std::size(kSizes)), kRunningAddr = 0x7f; // internal RAM, bit 0: the firmware's sequencer runs

std::unique_ptr<Machine> g;
std::vector<uint8_t> g_roms[kRoms];
float p[kNumParams];
double g_rate = 48000;
PanelKeys<kKeyCount> g_keys;
SongClock g_song;
bool g_dirty = true, g_build = true, g_factory = false;
bool g_remembers = false; // the song's own memory is in: the program must not put the factory's over it

// SHIFT + TEMPO in TRACK PLAY, stopped, steps the unit's sync mode: internal, S-d (DIN SYNC), S-t (TAPE), S-M (MIDI). The keys
// are pressed as a player would, until P64-P66 show the mode wanted (upstream runSyncMacro).
struct SyncMacro {
	int want = 0; // 0 nothing, 1 MIDI (S-M), 2 internal
	int step = 0, wait = 0, presses = 0;
	bool fromPattern = false, seen = false;
} g_macro;

bool running() { return g->board().hasProgram() && (g->board().cpu().ram()[kRunningAddr - 0x40] & 1) != 0; }
// 0x10 internal, 0x20 DIN SYNC, 0x40 TAPE, 0 MIDI
int syncSource() { return g->board().hasProgram() ? g->board().cpu().peek(0x17) & 0x70 : 0x10; }

void runMacro(int n)
{
	auto &m = g_macro;
	if (m.want == 0 || !g->board().hasProgram() || !g->powered())
		return;
	if (m.wait > 0) {
		m.wait -= n;
		return;
	}
	auto &b = g->board();
	const bool there = m.want == 1 ? syncSource() == 0 : syncSource() == 0x10;
	const auto press = [&](int key, bool down, double ms, int next) {
		b.setKey(key, down);
		g->wake();
		m.wait = int(std::lround(ms * 1e-3 * g_rate));
		m.step = next;
	};
	switch (m.step) {
	case 0: {
		if (there) {
			m.want = 0;
			return;
		}
		if (running())
			return; // once it stops
		const auto marks = lcdMarks(b.lcd());
		m.fromPattern = marks.text[4] || marks.text[5] || marks.text[6];
		m.presses = 0;
		if (marks.text[2])
			m.step = 2;
		else
			press(kTrack, true, 80, 1);
		return;
	}
	case 1: press(kTrack, false, 250, 2); return;
	case 2:
		if (there) {
			if (m.fromPattern)
				press(kPattern, true, 80, 6);
			else
				m.step = 7;
			return;
		}
		if (running() || ++m.presses > 5) { // a player took over: again once it stops
			m.step = 0;
			return;
		}
		press(kShift, true, 50, 3);
		return;
	case 3: press(kTempo, true, 100, 4); return;
	case 4: press(kTempo, false, 50, 5); return;
	case 5: press(kShift, false, 300, 2); return;
	case 6: press(kPattern, false, 250, 7); return;
	default:
		m.want = m.step = 0;
	}
}

// The machine around the ROMs that are here; the unit's memory goes along
void build()
{
	g_build = false;
	std::vector<uint8_t> ram, cart, factory;
	if (g && !g_factory) {
		ram.assign(g->board().ram().begin(), g->board().ram().end());
		cart.assign(g->board().cart().begin(), g->board().cart().end());
	}
	auto voices = g_roms[1], hi = g_roms[2], crash = g_roms[3], ride = g_roms[4];
	voices.resize(kVoiceRomSize / 2, 0x80); // upstream's stand-ins for a missing image: the middle of the DAC
	hi.resize(kVoiceRomSize / 2, 0x80);
	voices.insert(voices.end(), hi.begin(), hi.end());
	crash.resize(kCymbalRomSize, 0x80);
	ride.resize(kCymbalRomSize, 0x80);
	g = std::make_unique<Machine>(g_roms[0], voices, crash, ride);
	if (g_factory) // the firmware's own patterns and tracks
		g->loadState(Machine::factoryState(g_roms[0], voices, crash, ride));
	g_factory = false;
	if (!cart.empty())
		std::copy(cart.begin(), cart.end(), g->board().cart().begin());
	if (!ram.empty())
		g->loadRam(ram);
	g->setMacClockRatio(p[resonator]);
	g->prepare(g_rate);
	if (p[power] < 0.5f)
		g->powerOff();
	g_keys.clear();
	g_macro = {};
	g_dirty = true;
}

void apply()
{
	if (g_build)
		build();
	if (!g_dirty)
		return;
	g_dirty = false;
	auto &b = g->board();
	auto &v = g->voices();
	b.setTempo(p[tempo] / 10.0);
	b.setAccent(p[::accent] / 10.0);
	// At its default a trimmer is exactly the constant of the service notes
	const auto trim = [](int i, double factory) { return p[i] == kParams[i].def ? factory : p[i] / 10.0; };
	b.setTrimmers(trim(tm1, Board::kTm1Default), trim(tm2, Board::kTm2Default), trim(tm3, Board::kTm3Default));
	for (int c = 0; c < kChannelCount; ++c) {
		if (const double at = p[bd_level + c] / 10.0; at != v.level(c))
			v.setLevel(c, at);
		v.setPlugged(c, p[plug_bd + c] >= 0.5f);
	}
	v.setVolume(p[volume] / 10.0);
	g->setMacClockRatio(p[resonator]);
	if (b.cartridge() != (p[cartridge] >= 0.5f)) {
		b.setCartridge(!b.cartridge());
		g->wake();
	}
	b.setStartStopJack(p[foot] >= 0.5f);
	if (const bool on = p[power] >= 0.5f; on != g->powered()) {
		if (on)
			g->powerOn();
		else
			g->powerOff();
	}
}

} // namespace

int lemus_create(double sampleRate, uint32_t) // nothing in the unit is random
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	g_rate = sampleRate;
	for (auto &rom : g_roms)
		rom.clear();
	g.reset();
	g_factory = g_remembers = false;
	g_macro = {};
	g_keys = {};
	g_keys.prepare(sampleRate);
	g_song = {};
	g_song.prepare(sampleRate);
	build();
	return 0;
}

void lemus_destroy() { g.reset(); }

int lemus_set_rom(int index, const uint8_t *data, int size)
{
	if (index < 0 || index >= kRoms || size_t(size) != kSizes[index])
		return -1;
	g_roms[index].assign(data, data + size);
	g_factory = g_factory || (index == 0 && !g_remembers);
	g_build = true;
	return 0;
}

int lemus_get_num_params() { return kNumParams; }
const char *lemus_param_name(int i) { return kParams[i].name; }
float lemus_param_min(int i) { return kParams[i].min; }
float lemus_param_max(int i) { return kParams[i].max; }
float lemus_param_default(int i) { return kParams[i].def; }
int lemus_param_continuous(int i) { return kParams[i].continuous; }
float lemus_get_param(int i) { return i >= 0 && i < kNumParams ? p[i] : 0.0f; }

void lemus_set_param(int i, float value)
{
	if (i < 0 || i >= kNumParams || !std::isfinite(value))
		return;
	float v = std::clamp(value, kParams[i].min, kParams[i].max);
	if (!kParams[i].continuous)
		v = std::round(v);
	if (v == p[i])
		return;
	p[i] = v;
	if (i >= key_1)
		g_keys.set(i - key_1, v >= 0.5f);
	else
		g_dirty = true;
}

void lemus_note_on(int note, int velocity)
{
	apply();
	if (!g->powered() || velocity <= 0)
		return;
	for (const int byte : {0x90, note & 0x7f, std::min(velocity, 127)})
		g->midiIn(uint8_t(byte));
	g->wake();
}

void lemus_note_off(int) {} // a recording plays to its end
void lemus_all_notes_off() {}

void lemus_transport(float bpm, int playing) { g_song.song(bpm, playing != 0); }

void lemus_process(const float *, float *outL, float *outR, int frames)
{
	apply();
	auto &b = g->board();
	g_keys.advance(frames, [&b](int k, bool down) {
		b.setKey(k, down);
		g->wake();
	});
	if (const bool on = p[sync] >= 0.5f; on != g_macro.seen && b.hasProgram()) {
		g_macro.seen = on;
		g_macro.want = on ? 1 : 2;
		g_macro.step = g_macro.wait = 0;
	}
	runMacro(frames);

	const bool ready = p[sync] >= 0.5f && b.hasProgram() && g->powered() && g_macro.want == 0 && syncSource() == 0;
	int done = 0;
	const auto renderTo = [&](int end) {
		if (end <= done)
			return;
		float *out[kOutputs] = {outL + done, outR + done};
		g->render(out, end - done);
		done = end;
	};
	for (int i = 0; i < frames; ++i)
		g_song.tick(ready, [&](uint8_t byte) {
			renderTo(i);
			g->midiIn(byte);
		});
	renderTo(frames);
	b.takeMidiOut(); // MIDI OUT leads nowhere
}

uint32_t lemus_lamps()
{
	if (!g->powered() || !g->board().hasProgram())
		return 0;
	uint32_t bits = 0;
	for (int i = 0; i < kLedCount; ++i)
		bits |= g->board().ledLit(i) ? 1u << i : 0u;
	return bits | uint32_t(g->board().cartLed()) << 24 | (running() ? 1u << 26 : 0u);
}

// What the display shows, for the panel: 1 while it is on, the 16 steps' rows as bits, the triangles, the tracks, the words, the
// three digits' segments, the sync source, and 1 while the plugin's own hand is on the keys
int lemus_levels(float *out, int capacity)
{
	constexpr int kCount = 1 + 16 + 1 + 1 + 1 + 3 + 2;
	if (capacity < kCount)
		return kCount;
	const auto &b = g->board();
	const bool on = g->powered() && b.hasProgram() && !b.lcd().blank;
	const LcdMarks m = on ? lcdMarks(b.lcd()) : LcdMarks{};
	const auto bits = [](const bool *flags, int n) {
		int v = 0;
		for (int i = 0; i < n; ++i)
			v |= int(flags[i]) << i;
		return float(v);
	};
	*out++ = on ? 1.0f : 0.0f;
	for (const auto &step : m.dots)
		*out++ = bits(step, 10);
	*out++ = bits(m.triangles, 10);
	*out++ = bits(m.track, 4);
	*out++ = bits(m.text, 7);
	for (const uint8_t digit : m.digits)
		*out++ = float(digit);
	*out++ = float(syncSource());
	*out++ = g_macro.want != 0 ? 1.0f : 0.0f;
	return kCount;
}

// The battery-backed memory, then the cartridge's up to its last byte in use
int lemus_save_state(uint8_t *data, int capacity)
{
	if (!g->board().hasProgram())
		return 0;
	const auto &ram = g->board().ram();
	const auto &cart = g->board().cart();
	size_t used = cart.size();
	while (used > 0 && cart[used - 1] == 0)
		--used;
	const int size = int(ram.size() + used);
	if (size <= capacity) {
		std::copy(ram.begin(), ram.end(), data);
		std::copy_n(cart.begin(), used, data + ram.size());
	}
	return size;
}

int lemus_load_state(const uint8_t *data, int size)
{
	apply();
	auto &b = g->board();
	if (size < int(kRamSize) || size > int(kRamSize + kCartSize))
		return -1;
	b.cart().fill(0);
	std::copy(data + kRamSize, data + size, b.cart().begin());
	const bool on = g->powered();
	g->loadRam({data, data + kRamSize});
	if (!on)
		g->powerOff();
	g_macro = {};
	g_remembers = true;
	return 0;
}
