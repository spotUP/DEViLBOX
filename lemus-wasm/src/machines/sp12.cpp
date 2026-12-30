// The SP-12 behind lemus_abi.h. The controls, the keys, the keys that set the unit's sync mode, the cables and POWER follow lemus
// machines/sp12/plugin/PluginProcessor.cpp (AGPL-3.0). ROMs 0 and 1 are the program (16384 and 8192 bytes): with both the unit's
// own firmware runs, and notes go to its MIDI IN. Without them the factory sounds play from notes, as upstream's voice mode does.
// ROMs 2-7 are the sounds (32768 bytes each: MS1, MS2, MS3, MS4, LS12, LS34), 8 the level PROM (32 bytes), 9 the display's
// characters (4096 bytes). Without 2-8 the unit is silent.
// The SAMPLE input is not here: an instrument has no audio input. So the sample memory stays empty and is not saved.
// Upstream's host rounds the smallest numbers to zero, which wasm cannot: the filters' states are cleared here when they are down
// to 1e-30, or a kit that rings out would cost six times what it costs while it sounds.
// Lamps: bits 0-7 the latch at 8Ch, 8-15 the one at 90h (sp12/docs/panel.json, "leds"), a lit one as 1.
#include "../lcd_dots.h"
#include "../lemus_abi.h"
#include "../panel_keys.h"
#include "../song_clock.h"
#include "sp12/core/unit.h"

#include <algorithm>
#include <cmath>
#include <memory>

using namespace sp12;

// The states of the filters are private; an explicit instantiation may name them ([temp.spec.general])
void clearFaded(Analog &analog);
template <auto Fixed> struct FilterStates {
	friend void clearFaded(Analog &analog)
	{
		for (auto &filter : analog.*Fixed)
			for (double &x : filter.z)
				x = std::fabs(x) < 1e-30 ? 0.0 : x;
	}
};
template struct FilterStates<&Analog::m_fixed>;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "sp12_params.inc"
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
#include "sp12_params.inc"
#undef P
};

// The key matrix number of each key of the table (sp12/docs/panel.json, "keys")
constexpr int kKeyOf[] = {22, 21, 20, 29, 28, 27, 26, 25, 35, 36, 37, 38, 39, 30, 31, 32, 33, 34, 23, 16, 17, 18, 19, 10, 11, 12, 13, 24, 15,
	7, 6, 5, 4, 3, 2, 1, 0, 8, 9, 14}; // PLAY 1 to 8 as Unit::kPadKeys has them: the panel's board is mirrored
constexpr int kKeys = int(std::size(kKeyOf)), kFeet = 3, kButtons = kFeet + kKeys;
static_assert(kNumParams == foot_run + kButtons, "the foot switches and the keys are the last parameters");
constexpr int kFootOf[kFeet] = {2, 1, 0};
constexpr int kFirstPad = 0, kLastPad = 7; // matrix numbers of the play buttons
constexpr int kKeySync = 20, kKeyOne = 36, kKeyTwo = 37, kKeyEnter = 25;

// The unit has its 24 sounds at the notes 36 to 59 in an order of its own. Here notes 35 to 58 are the drums the app's other
// machines have there, and this is the unit's note for each: 35 bass 2, bass 1, rim, snare 1, claps 1, snare 2, 41 tom 1, hi-hat 1,
// tom 2, hi-hat 2, tom 3, hi-hat 3, tom 4, 48 electronic tom 1, crash, e. tom 2, ride 1, e. tom 3, ride 2, claps 2, e. tom 4,
// 56 cowbell, 57 and 58 the electronic snares
constexpr int kFirstNote = 35;
constexpr int kNoteOf[] = {38, 36, 39, 40, 49, 41, 47, 42, 48, 44, 50, 46, 52, 53, 58, 55, 54, 57, 56, 51, 59, 37, 43, 45};

constexpr int kRoms = 10;
constexpr size_t kSizes[kRoms] = {0x4000, 0x2000, kSoundRomSize, kSoundRomSize, kSoundRomSize, kSoundRomSize, kSoundRomSize, kSoundRomSize, 32, 4096};
constexpr int kSyncModeAddr = 0x64aa - 0x6000; // PluginProcessor.h
constexpr double kStateDelay = 1.0;

std::unique_ptr<Unit> g;
std::vector<uint8_t> g_roms[kRoms];
float p[kNumParams];
double g_rate = 48000;
PanelKeys<kButtons> g_keys;
SongClock g_song;
bool g_dirty = true, g_build = true, g_on = true, g_synced = false;
std::vector<uint8_t> g_memory; // the song's own memory, to go in when the program is there
std::vector<uint8_t> g_saved;  // the memory as the song gets it
int g_saveIn = 0;              // samples until it is copied again
int g_syncStep = -1, g_syncWait = 0;

bool hasProgram() { return !g_roms[0].empty() && !g_roms[1].empty(); }
bool complete()
{
	return std::none_of(g_roms + 2, g_roms + 9, [](const auto &rom) { return rom.empty(); });
}
bool syncMidi() { return g->board().ram()[size_t(kSyncModeAddr)] == 1; }
bool sequencerRuns() { return (g->board().leds90() & 0x02) == 0; }

void saveSoon() { g_saveIn = std::max(1, int(kStateDelay * g_rate)); }

void build()
{
	g_build = false;
	if (g && !g->voiceMode() && g_memory.empty())
		g_memory = g->board().ram();
	g.reset();
	g_keys.clear();
	g_dirty = true;
	g_syncStep = -1;
	if (!complete())
		return;
	Roms roms;
	if (hasProgram()) {
		roms.program = g_roms[0];
		roms.program.insert(roms.program.end(), g_roms[1].begin(), g_roms[1].end());
	}
	std::copy_n(g_roms + 2, 6, roms.sound.begin());
	roms.logProm = g_roms[8];
	g = std::make_unique<Unit>(roms);
	if (!hasProgram() || !g_memory.empty()) {
		if (hasProgram()) { // without the program the memory waits
			g->board().ram() = g_memory;
			g_memory.clear();
		}
		g->powerOn();
	} else {
		g->clearAllMemory(); // a new unit, with the firmware's own keys
	}
	g->prepare(g_rate);
	g_saved = hasProgram() ? g->board().ram() : std::vector<uint8_t>{};
}

void apply()
{
	if (g_build)
		build();
	if (!g_dirty || !g)
		return;
	g_dirty = false;
	for (int n = 0; n < 8; ++n)
		g->slider(n, p[slider_1 + n] / 10.0);
	auto &a = g->analog();
	a.mixPot = p[mix] / 10.0;
	a.metronomePot = p[metronome] / 10.0;
	for (int n = 0; n < 8; ++n)
		a.plugged[size_t(n)] = p[plug_1 + n] >= 0.5f;
	if (const bool on = p[power] >= 0.5f; on != g_on) {
		g_on = on;
		if (on) { // the battery kept the memory; the firmware takes its own time to start
			g->powerOn(false);
			g->prepare(g_rate);
		}
	}
	g->wake();
}

// The firmware's sync mode set as a player sets it: SYNC, 2 (MIDI) or 1 (internal), ENTER, once the sequencer is stopped
// (PluginProcessor.cpp runSyncMacro)
void setSyncMode(int frames)
{
	const bool want = p[Param::sync] >= 0.5f;
	if (g_syncStep < 0) {
		if (want == g_synced || sequencerRuns())
			return;
		g_synced = want;
		if (syncMidi() == want)
			return;
		g_syncStep = g_syncWait = 0;
	}
	if ((g_syncWait -= frames) > 0)
		return;
	const int keys[] = {kKeySync, g_synced ? kKeyTwo : kKeyOne, kKeyEnter};
	const bool down = g_syncStep % 2 == 0;
	g->key(keys[g_syncStep / 2], down);
	g_syncWait = int((down ? 0.15 : 0.45) * g_rate);
	if (++g_syncStep == 6) {
		g_syncStep = -1;
		saveSoon();
	}
}

} // namespace

int lemus_create(double sampleRate, uint32_t) // the hiss has a fixed seed in the core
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
	g_song = {};
	g_song.prepare(sampleRate);
	g_on = true;
	g_synced = false;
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
	g_build = g_build || index < 9;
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
	if (i >= foot_run)
		g_keys.set(i - foot_run, v >= 0.5f);
	else
		g_dirty = true;
	if (i >= foot_run || (i >= slider_1 && i < slider_1 + 8))
		saveSoon();
}

void lemus_note_on(int note, int velocity)
{
	apply();
	const int drum = note - kFirstNote;
	if (!g || !g_on || velocity <= 0 || drum < 0 || drum >= int(std::size(kNoteOf)))
		return;
	for (const int byte : {0x90, kNoteOf[drum], std::min(velocity, 127)})
		g->midi(uint8_t(byte));
	if ((g->board().leds90() & 0x01) == 0) // RECORD is lit: the note goes into the memory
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
		if (k < kFeet)
			g->board().setFootswitch(kFootOf[k], down);
		else if (const int key = kKeyOf[k - kFeet]; key >= kFirstPad && key <= kLastPad)
			g->pad(int(std::find(std::begin(Unit::kPadKeys), std::end(Unit::kPadKeys), key) - std::begin(Unit::kPadKeys)), down);
		else
			g->key(key, down);
		g->wake();
	});
	int done = 0;
	if (!g->voiceMode()) {
		setSyncMode(frames);
		const bool ready = p[Param::sync] >= 0.5f && syncMidi();
		for (int i = 0; i < frames; ++i)
			g_song.tick(ready, [&](uint8_t byte) {
				if (i > done)
					g->process(nullptr, outL + done, nullptr, nullptr, i - done);
				done = i;
				g->midi(byte);
			});
		if (g_saveIn > 0 && (g_saveIn -= frames) <= 0) {
			g_saveIn = 0;
			g_saved = g->board().ram();
		}
		g->board().takeMidiOut(); // no plug in MIDI OUT
	}
	g->process(nullptr, outL + done, nullptr, nullptr, frames - done);
	clearFaded(g->analog());
	std::copy_n(outL, frames, outR);
}

uint32_t lemus_lamps()
{
	if (!g || !g_on || g->voiceMode())
		return 0;
	return uint32_t(uint8_t(~g->board().leds8C())) | uint32_t(uint8_t(~g->board().leds90())) << 8;
}

int lemus_levels(float *out, int capacity)
{
	const bool on = g && g_on && !g->voiceMode() && g->board().lcd().displayOn;
	return LcdDots<2, 16>::write(out, capacity, on, [](int line, int column, int y) -> int {
		const auto &lcd = g->board().lcd();
		uint8_t text[16];
		lcd.line(line, text);
		const int c = text[column];
		if (y == 7 && lcd.cursor && lcd.addr == line * 0x40 + column)
			return 0x1f;
		return c < 16 ? lcd.cgram[(c & 7) * 8 + y] : g_roms[9].empty() ? 0 : g_roms[9][size_t(c * 16 + y)];
	});
}

// The firmware's memory changes all the time; the song gets a copy a second after the last key or slider moved
int lemus_save_state(uint8_t *data, int capacity)
{
	if (!g || g->voiceMode())
		return 0;
	std::copy_n(g_saved.begin(), std::min(int(g_saved.size()), capacity), data);
	return int(g_saved.size());
}

int lemus_load_state(const uint8_t *data, int size)
{
	if (size_t(size) != kRamSize)
		return -1;
	g_memory.assign(data, data + size);
	if (g && !g->voiceMode())
		g->board().ram() = g_memory; // build() takes the unit's own memory only when none waits
	g_build = true;
	return 0;
}
