// The R-100 behind lemus_abi.h. The controls, the kits, the first power-on and the MIDI clock follow lemus
// machines/r100/plugin/PluginProcessor.cpp (AGPL-3.0). ROM 0 and 1 are the program (U18 and U16, 32768 bytes each), 2 the sounds
// (524288 bytes), 3 the display's characters (4096 bytes), 4 and 5 the electronic and the jazz kit (524288 bytes each), 6 the
// factory memory (18811 bytes of SysEx). The drums are the firmware's: without 0-2 the unit is silent; 4-6 are extras.
// STEREO is the output. OUTPUTS 1-8 are not heard, as on a unit with no cable there; a cable in METRONOME takes the click away.
// Lamps: bits 0-7 the CPU's port 1, 8-15 its port 2, 16-23 the latch at 4300h, as the panel wires them.
#include "../lcd_dots.h"
#include "../lemus_abi.h"
#include "../panel_keys.h"
#include "../song_clock.h"
#include "r100/core/machine.h"

#include <algorithm>
#include <cmath>
#include <memory>

using namespace r100;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "r100_params.inc"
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
#include "r100_params.inc"
#undef P
};

// The key matrix place of each key of the table
constexpr int kKeyOf[] = {kGroup, kMulti, kInst, kErase, kCmd1Up, kCmd1Down, kCmd2Up, kCmd2Down, kCmd3Up, kCmd3Down, kCmd4Up, kCmd4Down, kCmd5Up, kCmd5Down,
	kCmd6Up, kCmd6Down, kCmd7Up, kCmd7Down, kCmd8Up, kCmd8Down, kNum7, kNum8, kNum9, kNum4, kNum5, kNum6, kNum1, kNum2, kNum3, kDec, kNum0, kInc, kTempo,
	kTiming, kTap, kStart, kStop};
constexpr int kKeys = int(std::size(kKeyOf)), kButtons = kKeys + kPads;
static_assert(kNumParams == key_group + kButtons, "the keys and the pads are the last parameters");

// The unit's own MIDI notes as the factory sets them are no drum map (38 is a bass drum, 44 the closed hat). So the notes 35 to 59,
// where the app's drum machines have their drums, go to MIDI IN as the unit's notes for these: BD1, BD2, BD3, SD1, CLAPS, SD2,
// 41 TOM LO, HH CLOSE, TOM LO, HH CLOSE, TOM MID, HH OPEN, TOM MID, TOM HI, 49 CRASH 1, TOM HI, RIDE 1, CHINA, RIDE 2, 54 RIDE 1,
// CRASH 2, RIDE 2, CRASH 2, CHINA, RIDE 2 (docs/firmware.md, "MIDI"). Every other note goes as it is.
constexpr int kFirstNote = 35;
constexpr uint8_t kNoteOf[] = {38, 36, 37, 40, 42, 41, 52, 44, 52, 44, 48, 46, 48, 45, 49, 45, 54, 58, 56, 54, 51, 56, 51, 58, 56};

constexpr int kRoms = 7, kNeeded = 3, kFont = 3, kElectronic = 4, kFactory = 6;
constexpr size_t kSizes[kRoms] = {0x8000, 0x8000, 0x80000, 4096, 0x80000, 0x80000, 18811};
constexpr double kPowerOnSeconds = 4.5; // the firmware's start (Machine::factoryState)
constexpr double kStateDelay = 1.0;
constexpr uint8_t kRunning = 0x08; // the latch at 4300h: DIN sync's start/stop

std::unique_ptr<Machine> g;
std::vector<uint8_t> g_roms[kRoms];
float p[kNumParams];
double g_rate = 48000;
PanelKeys<kButtons> g_keys;
std::vector<uint16_t> g_kits[3]; // each kit's sounds as words
int g_kitIn = 0;
SongClock g_song;
bool g_dirty = true, g_build = true, g_on = true;
std::vector<uint8_t> g_memory; // the song's own memory, to go in when the ROMs are there
std::vector<uint8_t> g_saved;  // the memory as the song gets it
std::vector<uint8_t> g_midiOut;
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
	g_dirty = true;
	if (g_roms[0].empty() || g_roms[1].empty() || g_roms[2].empty())
		return;
	auto program = g_roms[0];
	program.insert(program.end(), g_roms[1].begin(), g_roms[1].end());
	g = std::make_unique<Machine>(program, g_roms[2]);
	g_kits[0] = Pcm::words(g_roms[2].data(), g_roms[2].size());
	g_kitIn = 0;
	if (!g_roms[kFont].empty())
		g->board().lcd().setFont(g_roms[kFont].data());
	if (!g_memory.empty()) {
		g->loadRam(g_memory);
		g_memory.clear();
		g->board().runFrames(int(kPowerOnSeconds * kFrameRate));
	} else {
		g->loadState(Machine::factoryState(program, g_roms[2], Machine::factoryDump(g_roms[kFactory])));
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
	g->setMetronomeVolume(p[metronome] / 10.0);
	g->setMetronomePlugged(p[cable] >= 0.5f);
	// The kit's ROM into the socket, as upstream does it with the power on. A kit whose ROM isn't there plays as the stock one.
	const int wanted = int(p[kit]), k = g_kits[wanted].empty() ? 0 : wanted;
	if (k != g_kitIn) {
		g_kitIn = k;
		g->board().pcm().useWords(g_kits[k].data(), g_kits[k].size());
	}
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
	float *outs[Machine::kOutputs] = {outL + from, outR + from};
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
	for (auto &words : g_kits)
		words.clear();
	g_memory.clear();
	g_saved.clear();
	g.reset();
	g_keys = {};
	g_keys.prepare(sampleRate);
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
	if (index == kElectronic || index == kElectronic + 1)
		g_kits[index - kElectronic + 1] = Pcm::words(data, size_t(size));
	// The factory memory is for a unit that starts new: it never goes over the memory a song has
	g_build = g_build || index < kNeeded;
	g_dirty = true;
	if (index == kFont && g)
		g->board().lcd().setFont(g_roms[kFont].data());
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
	if (i >= key_group)
		g_keys.set(i - key_group, v >= 0.5f);
	else
		g_dirty = true;
	if (i >= key_group)
		saveSoon();
}

void lemus_note_on(int note, int velocity)
{
	apply();
	if (!g || !g_on || velocity <= 0)
		return;
	const int drum = note - kFirstNote;
	const int own = drum >= 0 && drum < int(std::size(kNoteOf)) ? kNoteOf[drum] : note & 0x7f;
	for (const int byte : {0x99, own, std::min(velocity, 127)}) // channel 10, as the unit leaves the factory
		send(uint8_t(byte));
	if (g->board().latch4300() & kRunning) // it may be recording: then the note goes into the memory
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
		if (k < kKeys)
			g->board().setKey(kKeyOf[k], down);
		else
			g->board().setPad(k - kKeys, down);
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
	g_midiOut.clear();
	g->board().takeMidiOut(g_midiOut); // no plug in MIDI OUT
}

uint32_t lemus_lamps()
{
	if (!g || !g_on)
		return 0;
	const auto &board = g->board();
	return uint32_t(board.portPins(1)) | uint32_t(board.portPins(2)) << 8 | uint32_t(board.latch4300()) << 16;
}

// The display, with its cursor and blink in the dots
int lemus_levels(float *out, int capacity)
{
	uint8_t dots[Hd44780::kLines][Hd44780::kChars][8]{};
	const bool on = g && g_on && g->board().lcd().displayOn();
	if (on && !g_roms[kFont].empty())
		g->board().lcd().render(dots);
	return LcdDots<Hd44780::kLines, Hd44780::kChars>::write(out, capacity, on, [&](int line, int column, int y) -> int { return dots[line][column][y]; });
}

// The song gets a copy of the memory a second after the last key or pad moved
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
