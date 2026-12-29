// The TB-303 behind lemus_abi.h. The controls, the calibration, the sync, the sleep and the switch in VOLUME follow lemus
// machines/tb303/plugin/PluginProcessor.cpp (AGPL-3.0). ROM 0 is the CPU's program (2048 bytes): with it the unit's own sequencer
// runs, and its pattern sounds while no note plays. Notes always drive the voice, as upstream.
// Ours: the tracker's steps (accent, slide, hammer, tie) set the CPU's lines themselves, where upstream reads overlapping notes.
// Lamps: bit 0 GATE, bits 1-21 the LEDs in the order of Machine::Led; for the panel's status line and service scope also what is
// at the voice: bits 22-28 the note, 29 ACCENT, 30 SLIDE.
#include "../lemus_abi.h"
#include "../panel_keys.h"
#include "tb303/core/machine.h"
#include "tb303/core/tempoclock.h"
#include "tb303/core/trims.h"
#include "tb303/core/units.h"
#include "tb303/core/voice.h"

#include <algorithm>
#include <cmath>
#include <memory>
#include <vector>

using namespace tb303;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "tb303_params.inc"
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
#include "tb303_params.inc"
#undef P
};

constexpr int kKeys = int(Machine::Key::Count);
static_assert(kNumParams == key_c + kKeys, "the keys are the last parameters");
constexpr int kAccentVelocity = MidiDriver::kAccentVelocity;
constexpr float kOnFrom = 0.05f;    // VOLUME under this is off (plugin/PowerSwitch.h, 0-1 there)
constexpr float kUnitTopHz = 1848;  // PluginProcessor.cpp: where FULL CUT OFF is the unit's own pot law
constexpr double kSyncGap = 1.15, kSyncStop = 3; // PluginProcessor.h: in periods of the CPU's scan clock
constexpr int kSyncLate = 5, kLong = 1 << 20;
// The units upstream lists, in the order they came here
constexpr Unit kUnits[] = {Unit::Factory, Unit::DinSync, Unit::Adolf, Unit::KaiTracid, Unit::AcidvoiceRe303,
                           Unit::FactoryV1, Unit::FactoryV2, Unit::FactoryV3};

struct Box {
	Machine machine;
	Voice voice;
	TempoClock clock;
	PanelKeys<kKeys> keys;
};
std::unique_ptr<Box> g;
float p[kNumParams];
double g_rate = 48000;
bool g_dirty = true, g_calDirty = true, g_started = false, g_rom = false, g_on = true;

// Notes: what the CPU would drive into the voice
CpuLines g_note;
unsigned g_triggers = 0;
int g_ties = 0; // steps that joined at the same pitch: their notes' ends are still to come
bool g_notesPlay = true, g_linesDirty = true, g_gate = false;
CpuLines g_lines; // what is at the voice
float g_bend = 0;

// The song as DIN sync master
double g_beat = 0, g_bpm = 125;
bool g_playing = false, g_wasSynced = false;
bool g_syncRun = false, g_syncClock = false, g_syncLine = false;
int g_syncLineFor = kLong, g_syncStopLeft = 0, g_syncSinceRun = 0, g_runLow = kLong;
int64_t g_syncNext = 0;

// Sleep
bool g_asleep = false;
int g_quiet = 0;
Voice::Probe g_quietFrom;

double knob(int param) { return double(p[param]) / 10; }

void wake()
{
	g_asleep = false;
	g_quiet = 0;
}

// The CUT OFF pot's law that reaches `hz` at full CUT OFF (PluginProcessor.cpp topLaw, potMidForTop)
double potMidForTop(double hz, int model)
{
	const auto work = [](int m) {
		auto c = unitCalibration(m);
		if (m >= 2)
			c.vcfRingHz = trims::tm3RingHz(trims::tm3For(500));
		std::vector<double> mids{c.taperAMid};
		for (double x = 0.6; x > 0.003; x *= 0.94)
			if (std::abs(x / c.taperAMid - 1) > 0.01)
				mids.push_back(x);
		std::sort(mids.begin(), mids.end(), std::greater<>());
		std::vector<std::pair<double, double>> points;
		for (const double x : mids) {
			c.cutoffTaperMid = x;
			points.push_back({std::log(fullCutOffHz(c)), std::log(x)});
		}
		return points;
	};
	static std::vector<std::pair<double, double>> laws[kLatestModel];
	auto &law = laws[model - 1];
	if (law.empty())
		law = work(model);
	const double x = std::log(hz);
	if (x <= law.front().first)
		return std::exp(law.front().second);
	for (size_t i = 1; i < law.size(); ++i)
		if (x <= law[i].first) {
			const double t = (x - law[i - 1].first) / (law[i].first - law[i - 1].first);
			return std::exp(law[i - 1].second + t * (law[i].second - law[i - 1].second));
		}
	return std::exp(law.back().second);
}

double trimmer(int param, double nominal)
{
	return std::abs(knob(param) - nominal) < 1e-4 ? nominal : knob(param);
}

int model() { return unitModel(kUnits[int(p[unit])]); }

// Where the Factory of a model has TM3 (PluginProcessor.h trimDefaults)
double factoryTm3(int m) { return trims::tm3For(m >= 2 ? 500.0 : unitCalibration(1).vcfRingHz); }

trims::Trims trimmers()
{
	const trims::Trims def;
	return {trimmer(tm1, def.tm1), trimmer(tm2, def.tm2), trimmer(tm3, factoryTm3(model())),
	        trimmer(tm4, def.tm4), trimmer(tm5, def.tm5), trimmer(tm6, def.tm6)};
}

void calibrate()
{
	const int m = model();
	Calibration c = unitCalibration(m);
	applyUnitParts(kUnits[int(p[unit])], m, c);
	const auto t = trimmers();
	if (m >= 2 || t.tm3 != factoryTm3(m)) // model 1: at its own TM3 the unit's ring exactly
		c.vcfRingHz = trims::tm3RingHz(t.tm3);
	c.vcoScale = trims::vcoScale(t);
	c.tuneCents = trims::tuneCents(t) + 100 * double(g_bend);
	c.cutoffTaperMid = m >= 2 && std::abs(p[full_cutoff] - kUnitTopHz) < 0.5f ? 0.0 : potMidForTop(p[full_cutoff], m);
	g->voice.setCalibration(c);
	g->machine.setIrqSeconds(trims::irqSeconds(t.tm2));
}

// PluginProcessor.cpp tempoBpm: 40 to 300 BPM over the knob
double tempoBpm()
{
	constexpr double rFixed = 1e6 * 40.0 / 260.0, b = 32.11;
	const double rPot = 1e6 * (std::pow(b, 1 - knob(tempo)) - 1) / (b - 1);
	return 300.0 * rFixed / (rFixed * trims::tempoRScale(trimmers().tm1) + rPot);
}

void apply()
{
	if (g_calDirty) {
		g_calDirty = false;
		calibrate();
		wake();
	}
	if (!g_dirty)
		return;
	g_dirty = false;
	Controls c;
	c.tuning = knob(tuning) + 0.5;
	c.cutoff = knob(cutoff);
	c.resonance = knob(resonance);
	c.envMod = knob(env_mod);
	c.decay = knob(decay);
	c.accent = knob(accent);
	c.volume = knob(volume);
	c.square = p[waveform] >= 0.5f;
	g->voice.setControls(c);
	g->machine.setMode(Machine::Mode(int(p[mode])));
	g->machine.setTrack(int(p[track]));
	wake();
	if (!g_started) { // settles the circuit on the stored knobs
		g_started = true;
		g->voice.prepare(g_rate);
		g->keys.prepare(g_rate);
	}
	const bool on = p[volume] >= kOnFrom;
	if (on == g_on)
		return;
	g_on = on;
	if (on) {
		g->machine.switchOn();
	} else {
		g_note.gate = false;
		g_ties = 0;
	}
	g_linesDirty = true;
}

// PluginProcessor.cpp renderVoice
void renderVoice(float *out, int n)
{
	if (g_asleep) {
		std::fill_n(out, n, 0.0f);
		return;
	}
	g->voice.render(out, n);
	float peak = 0;
	for (int i = 0; i < n; ++i)
		peak = std::max(peak, std::abs(out[i]));
	if (g_gate || peak > 1e-6f) {
		g_quiet = 0;
		return;
	}
	const auto now = g->voice.probe();
	if (g_quiet == 0)
		g_quietFrom = now;
	g_quiet += n;
	if (g_quiet < int(0.1 * g_rate))
		return;
	const bool megMoving = std::abs(now.meg - g_quietFrom.meg) > 1e-4 && std::max(now.meg, g_quietFrom.meg) >= 0.25;
	if (megMoving || std::abs(now.accentSweep - g_quietFrom.accentSweep) > 1e-4 || std::abs(now.veg - g_quietFrom.veg) > 1e-9) {
		g_quietFrom = now;
		g_quiet = n;
		return;
	}
	g_asleep = true;
}

void giveLines()
{
	g_linesDirty = false;
	if (g_note.gate)
		g_notesPlay = true;
	else if (g->machine.lines().gate)
		g_notesPlay = false;
	CpuLines lines = g_notesPlay ? g_note : g->machine.lines();
	if (!g_on)
		lines.gate = lines.accent = lines.slide = false;
	g->voice.setLines(lines, g_notesPlay ? g_triggers : g->machine.strobes());
	g_gate = lines.gate;
	g_lines = lines;
	wake();
}

// The song as DIN sync master, one sample (PluginProcessor.cpp processBlock): RUN after a stop the firmware sees, then the clocks
// of the 16th the song is in, each high and low long enough for it.
void syncTick(int gap)
{
	const double phase = g_beat * 24;
	const auto songClock = int64_t(std::floor(phase));
	const bool high = phase - std::floor(phase) < 0.5;
	if (g->machine.inReset()) {
	} else if (g_syncStopLeft > 0) {
		--g_syncStopLeft;
	} else if (!g_syncRun) {
		g_syncRun = true;
		g_syncSinceRun = 0;
	}
	if (g_syncRun && !g_syncClock) {
		const int64_t first = int64_t(std::floor(g_beat * 4)) * 6;
		if (g_syncSinceRun >= gap && songClock - first < kSyncLate) {
			g_syncClock = true;
			g_syncNext = first;
		}
		++g_syncSinceRun;
	}
	if (g_syncClock) {
		g_syncLineFor = std::min(g_syncLineFor + 1, kLong);
		if (!g_syncLine && g_syncNext <= songClock && g_syncLineFor >= gap) {
			g_syncLine = true;
			g_syncLineFor = 0;
			++g_syncNext;
		} else if (g_syncLine && g_syncLineFor >= gap && (!high || songClock != g_syncNext - 1)) {
			g_syncLine = false;
			g_syncLineFor = 0;
		}
	}
	g_beat += g_bpm / 60 / g_rate;
}

} // namespace

int lemus_create(double sampleRate, uint32_t) // the hiss has a fixed seed in the core
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	g_rate = sampleRate;
	g_dirty = g_calDirty = g_notesPlay = g_linesDirty = g_on = true;
	g_started = g_rom = g_gate = false;
	g_note = g_lines = {};
	g_triggers = 0;
	g_ties = 0;
	g_bend = 0;
	g_beat = 0;
	g_playing = g_wasSynced = g_syncRun = g_syncClock = g_syncLine = false;
	g_syncLineFor = g_runLow = kLong;
	wake();
	g = std::make_unique<Box>();
	g->machine.clearPatterns(); // a new unit has no patterns
	g->machine.powerOn();
	calibrate(); // works out the pot law, before the first block
	return 0;
}

void lemus_destroy() { g.reset(); }

int lemus_set_rom(int index, const uint8_t *data, int size)
{
	if (index != 0 || !g->machine.setRom(data, size_t(size)))
		return -1;
	g->machine.powerOn();
	g_rom = true;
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
	const float v = std::clamp(value, kParams[i].min, kParams[i].max);
	p[i] = kParams[i].continuous ? v : std::round(v);
	if (i >= key_c)
		g->keys.set(i - key_c, p[i] >= 0.5f);
	else if (i >= unit && i <= tm2)
		g_calDirty = true;
	else
		g_dirty = true;
}

void lemus_note_step(int note, int velocity, int mode)
{
	apply();
	if (note < 0 || note > 127 || !g_on)
		return;
	const bool joins = mode != 0 && g_note.gate;
	g_ties = joins && note == g_note.note ? g_ties + 1 : 0;
	g_note.note = note;
	g_note.accent = velocity >= kAccentVelocity;
	g_note.slide = joins && mode == 1;
	g_note.gate = true;
	if (!joins)
		++g_triggers;
	g_linesDirty = true;
}

void lemus_note_on(int note, int velocity) { lemus_note_step(note, velocity, 0); }

void lemus_note_off(int note)
{
	if (!g_note.gate || note != g_note.note)
		return;
	if (g_ties > 0) {
		--g_ties;
		return;
	}
	g_note.gate = false;
	g_linesDirty = true;
}

void lemus_all_notes_off()
{
	g_note.gate = false;
	g_ties = 0;
	g_linesDirty = true;
}

void lemus_bend(float semitones)
{
	if (!std::isfinite(semitones) || semitones == g_bend)
		return;
	g_bend = std::clamp(semitones, -96.0f, 96.0f);
	calibrate();
	wake();
}

void lemus_transport(float bpm, int playing)
{
	if (std::isfinite(bpm) && bpm > 0)
		g_bpm = bpm;
	if (playing != 0 && !g_playing)
		g_beat = 0;
	g_playing = playing != 0;
}

void lemus_process(const float *, float *outL, float *outR, int frames)
{
	apply();
	int done = 0;
	if (g_rom && g_on) {
		g->keys.advance(frames, [](int k, bool down) { g->machine.setKey(Machine::Key(k), down); });
		const bool plugged = p[sync] >= 0.5f, synced = plugged && g_playing, run = p[::run] >= 0.5f;
		const double scan = trims::irqSeconds(trimmers().tm2) * g_rate, bpm = tempoBpm();
		const int gap = int(std::ceil(kSyncGap * scan));
		if (!synced || !g_wasSynced) {
			g_syncRun = g_syncClock = g_syncLine = false;
			g_syncLineFor = kLong;
			g_syncStopLeft = std::max(0, int(kSyncStop * scan) - g_runLow);
		}
		g_wasSynced = synced;
		for (int i = 0; i < frames; ++i) {
			const bool inside = g->clock.advance(1.0 / g_rate, bpm, run && !synced);
			if (synced)
				syncTick(gap);
			const bool runLine = synced ? g_syncRun : run;
			g_runLow = runLine ? 0 : std::min(g_runLow + 1, kLong);
			g->machine.setRun(runLine);
			g->machine.setClock(synced ? g_syncClock && g_syncLine : inside && (!plugged || run));
			if (!g->machine.tick(g_rate) && !g_linesDirty)
				continue;
			if (i > done)
				renderVoice(outL + done, i - done);
			done = i;
			giveLines();
		}
	} else if (g_linesDirty) {
		giveLines();
	}
	if (frames > done)
		renderVoice(outL + done, frames - done);
	if (!g_on) // the voice runs on unheard until it rests
		std::fill_n(outL, frames, 0.0f);
	std::copy(outL, outL + frames, outR);
}

uint32_t lemus_lamps()
{
	uint32_t bits = (g_gate ? 1u : 0u) | uint32_t(g_lines.note & 127) << 22 | (g_lines.accent ? 1u << 29 : 0u) | (g_lines.slide ? 1u << 30 : 0u);
	if (g_on && g_rom)
		for (int l = 0; l < int(Machine::Led::Count); ++l)
			bits |= g->machine.led(Machine::Led(l)) > 0.5f ? 2u << l : 0u;
	return bits;
}

// The pattern memory, two 4-bit words in a byte
int lemus_save_state(uint8_t *data, int capacity)
{
	const auto &ram = g->machine.patternRam();
	for (int i = 0; i < std::min(Machine::kRamNibbles / 2, capacity); ++i)
		data[i] = uint8_t(ram[size_t(2 * i)] | ram[size_t(2 * i + 1)] << 4);
	return Machine::kRamNibbles / 2;
}

int lemus_load_state(const uint8_t *data, int size)
{
	if (size != Machine::kRamNibbles / 2)
		return -1;
	std::vector<uint8_t> ram(Machine::kRamNibbles);
	for (int i = 0; i < size; ++i) {
		ram[size_t(2 * i)] = data[i] & 0xf;
		ram[size_t(2 * i + 1)] = data[i] >> 4;
	}
	g->machine.setPatternRam(ram.data(), ram.size());
	g->machine.powerOn();
	return 0;
}
