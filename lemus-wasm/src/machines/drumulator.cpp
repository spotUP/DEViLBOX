// The Drumulator behind lemus_abi.h. The controls, the note table, the sync pulses and POWER follow lemus
// machines/drumulator/plugin/PluginProcessor.cpp (AGPL-3.0). ROM 0 is the operating system (8192 bytes): with it the unit's own
// firmware runs. ROMs 1-4 are the sounds (16384 bytes each, 1E 3E 4E 5E). A sound whose ROM is missing is silent.
// Notes always play the sounds as the firmware's MIDI mode does, also while the firmware runs.
// Two things differ from upstream, both outside its core. Without the operating system its core never ends the metronome's
// pulse, because the CPU's cycles time it; here the CPU then runs a program of three instructions of our own. And upstream's
// host rounds the smallest numbers to zero, which wasm cannot: the filters' states are cleared here when they are down to 1e-30.
#include "../hit_player.h"
#include "../lemus_abi.h"
#include "../panel_keys.h"
#include "drumulator/core/machine.h"

#include <algorithm>
#include <cmath>
#include <memory>

using namespace drumulator;

// The states of the filters are private; an explicit instantiation may name them ([temp.spec.general])
void clearFaded(Analog &analog);
template <auto Fixed, auto Toms> struct FilterStates {
	static void clear(Analog &analog)
	{
		const auto clearIfFaded = [](double &x) { x = std::fabs(x) < 1e-30 ? 0.0 : x; };
		for (auto &filter : analog.*Fixed)
			for (double &x : filter.x)
				clearIfFaded(x);
		for (auto &tom : analog.*Toms) {
			for (double &x : tom.s)
				clearIfFaded(x);
			clearIfFaded(tom.out);
			clearIfFaded(tom.s4);
		}
	}
	friend void clearFaded(Analog &analog) { FilterStates::clear(analog); }
};
template struct FilterStates<&Analog::m_fixed, &Analog::m_tom>;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "drumulator_params.inc"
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
#include "drumulator_params.inc"
#undef P
};

// The unit's key of each row of the table
constexpr int kKeyOf[] = {kPlayA, kPlayB, kPlayC, kPlayD, kRunStop, kFoot1, kFoot2, kCassette, kExtClock, kTempo, kAccent, kLevel, kSongSegment,
	kPercDrums, kSelectAuto, kRepeatSwing, kEndCopy, kMeasLength, kSegLength, kInsertErase, kDeleteRecord, kEnter, kClaveBass, kCowSnare, kClapRim,
	kHhoHiTom, kHhcMidTom, kRideLoTom, kLoadMetTrig, kSaveMem};
constexpr int kKeys = int(std::size(kKeyOf));
static_assert(kNumParams == key_play_a + kKeys, "the keys are the last parameters");

constexpr int kRoms = 5;
constexpr size_t kSizes[kRoms] = {8192, 16384, 16384, 16384, 16384};
constexpr int kMetronome = 12;
// OS 3.0's MIDI note table (0x18A3): notes 35-60 to the firmware's sounds, 12 the metronome, 15 none
constexpr int kNoteMap[26] = {6, 6, 8, 7, 2, 7, 11, 4, 11, 4, 10, 3, 10, 9, 5, 9, 5, 15, 15, 15, 15, 1, 15, 15, 0, kMetronome};
constexpr double kLevelDb = 8.9, kSyncPulse = 0.0015; // upstream's output level, and long enough for the unit's clock input
const float kGain = float(std::pow(10.0, kLevelDb / 20));

// LD A,0xC0; OUT (0x1B),A; HALT: the toms' transient lines at rest, then nothing
constexpr uint8_t kIdleProgram[] = {0x3E, 0xC0, 0xD3, 0x1B, 0x76};

std::unique_ptr<Machine> g;
std::vector<uint8_t> g_roms[kRoms];
float p[kNumParams];
double g_rate = 48000;
PanelKeys<kKeys> g_keys;
SongSync g_song;
bool g_dirty = true, g_build = true, g_factory = false, g_hadOs = false, g_line = false;
std::vector<uint8_t> g_memory; // the song's own memory, to go in when the program is there

bool hasOs() { return !g_roms[0].empty(); }

double factoryTrim()
{
	static const double trim = Analog::trimForOscillation(1200.0);
	return trim;
}

void build()
{
	g_build = false;
	if (g_memory.empty() && g && g_hadOs)
		g_memory = g->nvRam();
	g_hadOs = hasOs();
	std::vector<uint8_t> sound;
	for (int i = 1; i < kRoms; ++i) {
		auto rom = g_roms[i];
		rom.resize(kSizes[i], 0);
		sound.insert(sound.end(), rom.begin(), rom.end());
	}
	g = std::make_unique<Machine>();
	g->load(hasOs() ? g_roms[0] : std::vector<uint8_t>(std::begin(kIdleProgram), std::end(kIdleProgram)), sound);
	g->prepare(g_rate);
	if (hasOs() && g_factory && g_memory.empty())
		g->loadState(Machine::factoryState(g_roms[0], sound)); // the firmware's own memory clear
	g_factory = false;
	if (hasOs() && !g_memory.empty()) {
		g->setNvRam(g_memory);
		g->powerOn();
		g_memory.clear(); // without the operating system it waits
	}
	if (p[power] < 0.5f)
		g->powerOff();
	g_keys.clear();
	g_line = false;
	g_dirty = true;
}

void apply()
{
	if (g_build)
		build();
	if (!g_dirty)
		return;
	g_dirty = false;
	g->setMixVolume(p[mix] / 10.0);
	g->setClickVolume(p[metronome] / 10.0);
	g->setSlider(p[slider] / 10.0);
	auto &a = g->analog();
	// At its default a trimmer is exactly where the service manual's procedure leaves it
	const auto trim = [](int i) { return p[i] == kParams[i].def ? factoryTrim() : p[i] / 10.0; };
	if (trim(rt4) != a.tomTrim(0) || trim(rt3) != a.tomTrim(1)) {
		a.setTomTrim(0, trim(rt4));
		a.setTomTrim(1, trim(rt3));
		g->wake(); // the toms' rest moves
	}
	static bool jumper[2];
	for (int t = 0; t < 2; ++t)
		if (const bool on = p[osc_lt + t] >= 0.5f; on != jumper[t] || on) {
			jumper[t] = on;
			a.setTomOscJumper(t, on);
			g->wake();
		}
	if (const bool on = p[power] >= 0.5f; on != g->powered()) {
		if (on)
			g->powerOn();
		else
			g->powerOff();
	}
}

} // namespace

int lemus_create(double sampleRate, uint32_t) // the hiss has fixed seeds in the core
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	g_rate = sampleRate;
	for (auto &rom : g_roms)
		rom.clear();
	g_memory.clear();
	g.reset();
	g_factory = g_hadOs = false;
	g_keys = {};
	g_keys.prepare(sampleRate);
	g_song = {};
	g_song.prepare(sampleRate, kSyncPulse);
	build();
	return 0;
}

void lemus_destroy() { g.reset(); }

int lemus_set_rom(int index, const uint8_t *data, int size)
{
	if (index < 0 || index >= kRoms || size_t(size) != kSizes[index])
		return -1;
	g_roms[index].assign(data, data + size);
	g_factory = g_factory || index == 0;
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
	if (i >= key_play_a)
		g_keys.set(i - key_play_a, v >= 0.5f);
	else
		g_dirty = true;
}

void lemus_note_on(int note, int velocity)
{
	apply();
	const int sound = note >= 35 && note <= 60 ? kNoteMap[note - 35] : 15, level = velocity >> 3;
	if (!g->powered() || sound > kMetronome || level <= 0)
		return;
	if (sound == kMetronome) {
		g->board().clickDirect();
		g->wake();
	} else {
		g->playSound(sound, std::min(level, 15));
	}
}

void lemus_note_off(int) {} // a recording plays to its end
void lemus_all_notes_off() {}

void lemus_transport(float bpm, int playing) { g_song.song(bpm, playing != 0); }

void lemus_process(const float *, float *outL, float *outR, int frames)
{
	apply();
	g_keys.advance(frames, [](int k, bool down) { g->setKey(kKeyOf[k], down); });
	const bool synced = p[Param::sync] >= 0.5f && g_song.playing();
	if (!synced)
		g_song.stop();
	int done = 0;
	for (int i = 0; i < frames; ++i) {
		const bool line = synced && g_song.tick();
		if (line == g_line)
			continue;
		g->render(outL + done, nullptr, i - done);
		done = i;
		g->board().setSyncIn(g_line = line);
	}
	g->render(outL + done, nullptr, frames - done);
	clearFaded(g->analog());
	for (int i = 0; i < frames; ++i)
		outL[i] *= kGain;
	std::copy_n(outL, frames, outR);
}

// The LED group's seven latch bits, then 1 while the unit listens on its MIDI IN
uint32_t lemus_lamps() { return hasOs() ? uint32_t(g->display().leds) | (g->board().midiListening() ? 1u << 8 : 0u) : 0u; }

// The four digits' segments, as the display latch has them
int lemus_levels(float *out, int capacity)
{
	const auto d = g->display();
	for (int i = 0; i < std::min(4, capacity); ++i)
		out[i] = float(d.digits[size_t(i)]);
	return 4;
}

int lemus_save_state(uint8_t *data, int capacity)
{
	if (!hasOs())
		return 0;
	const auto ram = g->nvRam();
	std::copy_n(ram.begin(), std::min(int(ram.size()), capacity), data);
	return int(ram.size());
}

int lemus_load_state(const uint8_t *data, int size)
{
	if (size != kNvRamBytes)
		return -1;
	g_memory.assign(data, data + size);
	g_build = true;
	return 0;
}
