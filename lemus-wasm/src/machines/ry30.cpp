// The RY30 behind lemus_abi.h. The controls, the first power-on and the MIDI clock follow lemus
// machines/ry30/plugin/PluginProcessor.cpp (AGPL-3.0). ROM 0 is the program (131072 bytes), 1 and 2 the waves (XJ293A0 and XJ294B0,
// 1048576 bytes each), 3 the display's characters (4096 bytes). The drums are the firmware's: without 0-2 the unit is silent.
// OUTPUT is the output. What the unit's own voices send to INDIV OUT 1 and 2 is not heard, as on a unit with no cable there.
// Lamps: bit 0 the beat, 1 SENSE, 2 the sequencer runs (the display has it, there is no lamp).
#include "../lcd_dots.h"
#include "../lemus_abi.h"
#include "../panel_keys.h"
#include "../song_clock.h"
#include "ry30/core/machine.h"

#include <algorithm>
#include <cmath>
#include <memory>

using namespace ry30;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "ry30_params.inc"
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
#include "ry30_params.inc"
#undef P
};

// The key matrix place of each key of the table
constexpr int kKeyOf[] = {kPattern, kSong, kUtility, kNum7, kNum8, kNum9, kTempo, kPadBank, kVoiceEdit, kNum4, kNum5, kNum6, kMacroRec, kPageMinus, kPagePlus,
	kNum1, kNum2, kNum3, kMacro, kExit, kEnter, kPage, kNum0, kMinus, kRec, kStop, kStart, kDec, kInc, kLeft, kRight, kSense, kClear};
constexpr int kKeys = int(std::size(kKeyOf)), kPads = int(kPadCount), kButtons = 1 + kKeys + kPads; // the foot switch first
static_assert(kNumParams == foot + kButtons, "the foot switch, the keys and the pads are the last parameters");
constexpr int kPadOf[kPads] = {kPadA, kPadB, kPadC, kPadD, kPadE, kPadF, kPadG, kPadH, kPadI, kPadJ, kPadK, kPadL};

// The unit's own notes 0 to 95 play its voices 100 to 195 in their order, which is no drum map. So the notes 35 to 59, where the
// app's drum machines have their drums, strike the pads (0 A to 11 L), by what is printed at them: 35 and 36 BD, 37 PERC1, 38 SD,
// PERC2, SD, 41 TOM4, closed, 43 TOM4, closed, 45 TOM3, open, 47 TOM3, 48 TOM2, crash, TOM1, 51 ride, crash, ride, 54 PERC1, crash,
// PERC2, 57 crash, PERC1, 59 ride. Every other note goes to the unit as it is.
constexpr int kFirstNote = 35;
constexpr int kPadFor[] = {6, 6, 5, 7, 11, 7, 8, 9, 8, 9, 2, 3, 2, 1, 10, 0, 4, 10, 4, 5, 10, 11, 10, 5, 4};

constexpr int kRoms = 4;
constexpr size_t kSizes[kRoms] = {kProgramSize, kWaveSize / 2, kWaveSize / 2, 4096};
constexpr double kPowerOnSeconds = 2.5; // the firmware's start (Machine::factoryState)
constexpr double kStateDelay = 1.0;

std::unique_ptr<Machine> g;
std::vector<uint8_t> g_roms[kRoms];
float p[kNumParams];
double g_rate = 48000;
PanelKeys<kButtons> g_keys;
PanelKeys<kPads> g_struck; // the pads as notes strike them
float g_force[kPads];     // and how hard
SongClock g_song;
bool g_dirty = true, g_build = true, g_on = true;
std::vector<uint8_t> g_memory; // the song's own memory, to go in when the ROMs are there
std::vector<uint8_t> g_saved;  // the memory as the song gets it
int g_saveIn = 0;              // samples until it is copied again

void saveSoon() { g_saveIn = std::max(1, int(kStateDelay * g_rate)); }
void save() { g_saved.assign(g->board().ram().begin(), g->board().ram().end()); }

void build()
{
	g_build = false;
	if (g && g_memory.empty())
		g_memory.assign(g->board().ram().begin(), g->board().ram().end());
	g.reset();
	g_keys.clear();
	g_struck.clear();
	g_dirty = true;
	if (g_roms[0].empty() || g_roms[1].empty() || g_roms[2].empty())
		return;
	auto wave = g_roms[1];
	wave.insert(wave.end(), g_roms[2].begin(), g_roms[2].end());
	g = std::make_unique<Machine>(g_roms[0], wave);
	if (!g_memory.empty()) {
		g->loadRam(g_memory);
		g_memory.clear();
		g->board().runFrames(int(kPowerOnSeconds * Machine::kFrameRate));
	} else {
		g->loadState(Machine::factoryState(g_roms[0], wave));
	}
	g->prepare(g_rate);
	save();
}

void apply()
{
	if (g_build)
		build();
	if (!g_dirty || !g)
		return;
	g_dirty = false;
	g->setVolume(p[volume] / 10.0);
	auto &board = g->board();
	board.setData(p[data] / 10.0);
	board.setWheel(0.5 + p[wheel] / 10.0);
	board.setSelector(int(p[selector]));
	if (const bool on = p[power] >= 0.5f; on != g_on) {
		g_on = on;
		if (on) // the battery kept the memory; the firmware takes its own time to start
			g->powerOn();
		else
			g->powerOff();
	}
}

void send(uint8_t byte)
{
	g->board().midiIn(byte);
	g->wake();
}

void render(float *outL, float *outR, int from, int to)
{
	float *outs[Machine::kOutputs] = {outL + from, outR + from, nullptr, nullptr};
	if (to > from)
		g->render(outs, to - from);
}

} // namespace

int lemus_create(double sampleRate, uint32_t)
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	g_rate = sampleRate;
	for (auto &rom : g_roms)
		rom.clear();
	g_memory.clear();
	g_saved.clear();
	g.reset();
	g_keys = {};
	g_keys.prepare(sampleRate);
	g_struck = {};
	g_struck.prepare(sampleRate);
	g_song = {};
	g_song.prepare(sampleRate);
	g_on = true;
	g_saveIn = 0;
	g_build = true;
	return 0;
}

void lemus_destroy() { g.reset(); }

int lemus_set_rom(int index, const uint8_t *data, int size)
{
	if (index < 0 || index >= kRoms || size_t(size) != kSizes[index])
		return -1;
	g_roms[index].assign(data, data + size);
	g_build = g_build || index < 3;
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
	if (i >= foot)
		g_keys.set(i - foot, v >= 0.5f);
	else
		g_dirty = true;
	if (i >= foot || i == data || i == wheel || i == selector)
		saveSoon();
}

void lemus_note_on(int note, int velocity)
{
	apply();
	if (!g || !g_on || velocity <= 0)
		return;
	velocity = std::min(velocity, 127);
	if (const int drum = note - kFirstNote; drum >= 0 && drum < int(std::size(kPadFor))) {
		const int pad = kPadFor[drum];
		g_force[pad] = float(velocity) / 127;
		g_struck.set(pad, true);
		g_struck.set(pad, false); // held as long as the firmware needs to see it
	} else {
		for (const int byte : {0x90, note & 0x7f, velocity})
			send(uint8_t(byte));
	}
	if (g->board().ram()[kRunningAddr] != 0) // it may be recording: then the note goes into the memory
		saveSoon();
}

void lemus_note_off(int) {} // a recording plays to its end
void lemus_all_notes_off() {}

void lemus_transport(float bpm, int playing) { g_song.song(bpm, playing != 0); }

void lemus_process(const float *, float *outL, float *outR, int frames)
{
	apply();
	if (!g || !g_on) {
		std::fill_n(outL, frames, 0.0f);
		std::fill_n(outR, frames, 0.0f);
		return;
	}
	g_keys.advance(frames, [](int k, bool down) {
		if (k == 0)
			g->board().setFootswitch(down);
		else if (k <= kKeys)
			g->board().setKey(kKeyOf[k - 1], down);
		else
			g->board().setPad(kPadOf[k - 1 - kKeys], down);
		g->wake();
	});
	g_struck.advance(frames, [](int k, bool down) {
		g->board().setPad(kPadOf[k], down, g_force[k]);
		g->wake();
	});
	int done = 0;
	for (int i = 0; i < frames; ++i)
		g_song.tick(p[Param::sync] >= 0.5f, [&](uint8_t byte) {
			render(outL, outR, done, i);
			done = i;
			send(byte);
		});
	render(outL, outR, done, frames);
	if (g_saveIn > 0 && (g_saveIn -= frames) <= 0) {
		g_saveIn = 0;
		save();
	}
	g->board().takeMidiOut(); // no plug in MIDI OUT
}

uint32_t lemus_lamps()
{
	if (!g || !g_on)
		return 0;
	return (g->board().led(0) ? 1u : 0u) | (g->board().led(1) ? 2u : 0u) | (g->board().ram()[kRunningAddr] ? 4u : 0u);
}

// The display, then its cursor: 0 none, or its place + 1, + 64 as an underline, + 128 blinking
int lemus_levels(float *out, int capacity)
{
	using Dots = LcdDots<2, kLcdColumns>;
	const bool on = g && g_on && g->board().lcd().displayOn;
	const int n = Dots::write(out, capacity - 1, on, [](int line, int column, int y) -> int {
		const auto &lcd = g->board().lcd();
		uint8_t text[kLcdColumns];
		lcd.line(line, text);
		const int c = text[column];
		return c < 16 ? lcd.cgram[(c & 7) * 8 + y] : g_roms[3].empty() ? 0 : g_roms[3][size_t(c * 16 + y)];
	});
	if (n == 0)
		return 0;
	out[n] = 0;
	if (on)
		if (const auto &lcd = g->board().lcd(); lcd.cursor() >= 0)
			out[n] = float(lcd.cursor() + 1 + (lcd.cursorOn ? 64 : 0) + (lcd.blinkOn ? 128 : 0));
	return n + 1;
}

// The song gets a copy of the memory a second after the last key, pad or slider moved
int lemus_save_state(uint8_t *data, int capacity)
{
	if (!g)
		return 0;
	std::copy_n(g_saved.begin(), std::min(int(g_saved.size()), capacity), data);
	return int(g_saved.size());
}

int lemus_load_state(const uint8_t *data, int size)
{
	if (size_t(size) != kRamSize)
		return -1;
	g_memory.assign(data, data + size);
	g_build = true;
	return 0;
}
