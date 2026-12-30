// The HR-16 and the HR-16:B behind lemus_abi.h: one board, the ROMs decide which. The controls, the first power-on, the notes and
// the MIDI clock follow lemus machines/hr16/plugin/PluginProcessor.cpp (AGPL-3.0). ROM 0 is the program (32768 bytes), 1 and 2 the
// sounds (U16 and U15, 524288 bytes each), 3 the display's characters (4096 bytes). The drums are the firmware's: without 0-2 the
// unit is silent.
// OUT 1 is the output. What the unit's own mix sends to OUT 2 is not heard, as on a unit with no cable there.
// Lamps: bit 0 SONG, 1-7 the other bits of the LED latch (hr16/core/board.h Led), 8 PATT; a lit one as 1.
#include "../lcd_dots.h"
#include "../lemus_abi.h"
#include "../panel_keys.h"
#include "../song_clock.h"
#include "hr16/core/machine.h"

#include <algorithm>
#include <cmath>
#include <memory>

using namespace hr16;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "hr16_params.inc"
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
#include "hr16_params.inc"
#undef P
};
constexpr int kButtons = kNumParams - key_copy;
static_assert(pad_kick == int(key_copy) + int(kKeyCount) && kButtons == int(kKeyCount) + int(kPadCount), "the keys, then the pads, are the last parameters");

// The unit's note for each of the notes 35 to 62 (docs/firmware.md, "MIDI"; its default kit). It has one note a drum; here the
// notes the app's other machines have there play the nearest drum: 35 and 36 kick, 37 perc 1, 38 snare, claps, snare, 41 tom 4,
// closed hat, 43 tom 3, mid hat, 45 tom 2, open hat, tom 2, 48 tom 1, crash, tom 1, 51 ride, 54 perc 2, 56 perc 3, 57 crash, 59 ride,
// 60 perc 4
constexpr int kFirstNote = 35;
constexpr int kNoteOf[] = {35, 35, 65, 38, 39, 38, 63, 42, 41, 44, 45, 46, 45, 48, 49, 48, 51, 0, 0, 62, 0, 67, 49, 0, 51, 68};

constexpr int kRoms = 4;
constexpr size_t kSizes[kRoms] = {kProgramSize, 0x80000, 0x80000, 4096};
constexpr double kPowerOnSeconds = 2.5; // the firmware's power-on screen (Machine::factoryState)
constexpr double kStateDelay = 1.0;
const float kLevel = float(std::pow(10.0, 16.3 / 20)); // Hr16Processor::kLevelDb

std::unique_ptr<Machine> g;
std::vector<uint8_t> g_roms[kRoms];
float p[kNumParams];
double g_rate = 48000;
PanelKeys<kButtons> g_keys;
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
	g_dirty = true;
	auto program = g_roms[0];
	if (g_roms[1].empty() || g_roms[2].empty() || program.empty() || !Board::prepareRom(program))
		return;
	auto sound = g_roms[1];
	sound.insert(sound.end(), g_roms[2].begin(), g_roms[2].end());
	g = std::make_unique<Machine>(program, sound);
	g->board().setSlider(p[slider] / 10.0);
	if (!g_memory.empty()) {
		g->loadRam(g_memory);
		g_memory.clear();
		g->board().runFrames(int(kPowerOnSeconds * kFrameRate));
	} else {
		g->loadState(Machine::factoryState(program, sound, p[slider] / 10.0));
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
	g->board().setSlider(p[slider] / 10.0);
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
	float *outs[Dm3ag::kOutputs] = {outL + from, outR + from, nullptr, nullptr};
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
	if (i >= key_copy)
		g_keys.set(i - key_copy, v >= 0.5f);
	else
		g_dirty = true;
	if (i >= key_copy || i == slider)
		saveSoon();
}

void lemus_note_on(int note, int velocity)
{
	apply();
	const int drum = note - kFirstNote;
	if (!g || !g_on || velocity <= 0 || drum < 0 || drum >= int(std::size(kNoteOf)) || kNoteOf[drum] == 0)
		return;
	for (const int byte : {0x90, kNoteOf[drum], std::min(velocity, 127)})
		send(uint8_t(byte));
	if (g->board().ledLit(kLedRecord)) // the note goes into the memory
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
		if (k < kKeyCount)
			g->board().setKey(k, down);
		else
			g->board().setPad(k - kKeyCount, down);
	});
	int done = 0;
	for (int i = 0; i < frames; ++i)
		g_song.tick(p[Param::sync] >= 0.5f, [&](uint8_t byte) {
			render(outL, outR, done, i);
			done = i;
			send(byte);
		});
	render(outL, outR, done, frames);
	for (int i = 0; i < frames; ++i) {
		outL[i] *= kLevel;
		outR[i] *= kLevel;
	}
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
	const uint8_t latch = g->board().leds();
	return uint32_t(uint8_t(~latch)) | uint32_t(latch & 1) << 8;
}

// The display, then its cursor: 0 none, or its place + 1, + 64 as an underline, + 128 blinking
int lemus_levels(float *out, int capacity)
{
	using Dots = LcdDots<2, 16>;
	const bool on = g && g_on && g->board().lcd().displayOn;
	const int n = Dots::write(out, capacity - 1, on, [](int line, int column, int y) -> int {
		const auto &lcd = g->board().lcd();
		uint8_t text[16];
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
