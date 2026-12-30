// The TR-909 behind lemus_abi.h. The controls, the calibration, notes, sync and the warm start follow lemus
// machines/tr909/plugin/PluginProcessor.cpp (AGPL-3.0). ROMs: 0 the CPU's program v4.0 (8192 bytes): with it the unit's own
// sequencer runs; 1 to 3 the samples of the hi-hats, the crash and the ride (32768 each), without which these are silent; 4 the
// program v1.0, only for the factory patterns in it.
// Two ways to play (lemus_play_hits): the voicing board live, or, for the audio thread, only the CPU and the strikes, over hits
// the live board rendered before. A note strikes its voice by upstream's law for a 909 without firmware, so it sounds at once and
// needs no free MIDI channel; the CPU's own strikes come from its latches.
// Lamps: bits 0-10 a strike of each voice, 11 running. Levels: the 40 LEDs (Machine::Led), the three
// digits, the firmware's sync mode (0 INT, 1 MIDI, 2 DIN) and the tempo value it runs at on INT (-1 none).
#include "../hit_player.h"
#include "../lemus_abi.h"
#include "../panel_keys.h"
#include "tr909/core/factory.h"
#include "tr909/core/machine.h"
#include "tr909/core/revisions.h"
#include "tr909/core/voiceboard.h"

#include <array>
#include <memory>
#include <vector>

using namespace tr909;
using Key = Machine::Key;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "tr909_params.inc"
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
#include "tr909_params.inc"
#undef P
};

constexpr int kKeys = int(Key::Count) - 1; // all but the matrix's empty place
static_assert(kNumParams == key_1 + kKeys, "the keys are the last parameters");
Key keyOf(int i) { return Key(i < int(Key::Row2Bit2) ? i : i + 1); }

// The strikes: both hats are voices here, in one circuit on the board
enum Strike { sBD, sSD, sLT, sMT, sHT, sRS, sHC, sCH, sOH, sCR, sRD, kStrikes };
constexpr Voice kVoiceOf[kStrikes] = {Voice::BD, Voice::SD, Voice::LT, Voice::MT, Voice::HT, Voice::RS,
                                      Voice::HC, Voice::HH, Voice::HH, Voice::CR, Voice::RD};
constexpr int kLevelOf[kStrikes] = {bd_level, sd_level, lt_level, mt_level, ht_level, rs_level, hc_level, hh_level, hh_level, cr_level, rd_level};

const std::pair<int, double Controls::*> kKnobs[] = {
	{bd_tune, &Controls::bdTune}, {bd_level, &Controls::bdLevel}, {bd_attack, &Controls::bdAttack}, {bd_decay, &Controls::bdDecay},
	{sd_tune, &Controls::sdTune}, {sd_level, &Controls::sdLevel}, {sd_tone, &Controls::sdTone}, {sd_snappy, &Controls::sdSnappy},
	{lt_tune, &Controls::ltTune}, {lt_level, &Controls::ltLevel}, {lt_decay, &Controls::ltDecay}, {mt_tune, &Controls::mtTune},
	{mt_level, &Controls::mtLevel}, {mt_decay, &Controls::mtDecay}, {ht_tune, &Controls::htTune}, {ht_level, &Controls::htLevel},
	{ht_decay, &Controls::htDecay}, {rs_level, &Controls::rsLevel}, {hc_level, &Controls::hcLevel}, {hh_level, &Controls::hhLevel},
	{ch_decay, &Controls::chDecay}, {oh_decay, &Controls::ohDecay}, {cr_level, &Controls::crLevel}, {cr_tune, &Controls::crTune},
	{rd_level, &Controls::rdLevel}, {rd_tune, &Controls::rdTune}, {volume, &Controls::volume}};

// The latches of each voice (PluginProcessor.cpp kDac, kTrigReg, kTrigBit)
constexpr int kDac[kVoices] = {1, 2, 3, 4, 5, 6, 6, 7, 8, 8};
constexpr int kTrigReg[kVoices] = {9, 9, 9, 9, 9, 10, 10, 10, 10, 10};
constexpr int kTrigBit[kVoices] = {1, 2, 3, 4, 5, 1, 6, 2, 4, 5};
constexpr uint8_t kClosed = 0x08; // latch 10
// The accent code for a velocity, every 8th velocity and straight lines between (voiceModeNote)
constexpr int kAnalog[17] = {2, 3, 4, 5, 6, 8, 10, 12, 14, 17, 21, 27, 33, 41, 49, 57, 63};
constexpr int kSampled[17] = {1, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 63};

const int *lawOf(int voice) { return voice >= int(Voice::HH) ? kSampled : kAnalog; }
int codeOf(int voice, int velocity)
{
	const int *law = lawOf(voice);
	const int k = std::min(15, velocity / 8);
	const double x0 = 8.0 * k, x1 = k == 15 ? 127.0 : 8.0 * (k + 1);
	return std::clamp(int(std::lround(law[k] + (law[k + 1] - law[k]) * (velocity - x0) / (x1 - x0))), 0, 63);
}
// The softest velocity that gives at least `code`; 0: the code is under every note's
int velocityOf(int voice, int code)
{
	if (code < codeOf(voice, 1))
		return code > 0 ? 1 : 0;
	int velocity = 1;
	while (velocity < 127 && codeOf(voice, velocity) < code)
		++velocity;
	return velocity;
}

constexpr double kWarmSeconds = 1.0, kStopGap = 0.004; // PluginProcessor.h
constexpr int kSyncModeAddr = 0x63, kTempoAddr = 0x30;
constexpr float kRenderVolume = 7;

struct Unit {
	Machine machine;
	PanelKeys<kKeys> keys;
	PowerFade power;
	Strikes strikes;
	std::unique_ptr<VoiceBoard> board; // none while hits play
};
std::unique_ptr<Unit> g;
float p[kNumParams];
double g_rate = 48000;
bool g_hits = false, g_rom = false, g_on = true, g_running = false, g_dirty = true, g_calDirty = true, g_asleep = false;
std::vector<uint8_t> g_samples[3];
std::array<uint8_t, 16> g_latch{}; // while hits play there is no board to keep them
std::array<uint8_t, 16> g_cpu{};   // what the CPU wrote last; a note's strike goes over it
std::array<int, kVoices> g_trig{}; // samples a note still holds its trigger
std::array<int, kStrikes> g_shown{};
uint32_t g_struck = 0;
double g_stateAcc = 0;
// The song as MIDI clock master
bool g_songPlaying = false, g_started = false;
double g_bpm = 125, g_clock = 0;
int g_sinceTransport = 1 << 20, g_macro = 0, g_macroStep = 0;

uint8_t latch(int reg) { return g->board ? g->board->latch(reg) : g_latch[size_t(reg)]; }
void setLatch(int reg, uint8_t value)
{
	g_latch[size_t(reg)] = value;
	if (g->board)
		g->board->write(reg, value);
	g_asleep = false;
}

Calibration calibration()
{
	auto cal = unitCalibration();
	for (const auto &[k, v] : revisionParts(kAgeSerial[int(p[age])]))
		cal.parts[k] = v;
	setBdPitch(cal, p[bdpitch]);
	return cal;
}

void applyBoard()
{
	auto &b = *g->board;
	if (g_calDirty)
		b.setCalibration(calibration());
	Controls c;
	for (const auto &[i, field] : kKnobs)
		c.*field = p[i] / 10.0;
	c.hcTm = p[tm] == kParams[tm].def ? -1.0 : p[tm] / 10.0; // at its default the unit's own trim, exactly
	b.setControls(c);
	for (int v = 0; v < kVoices; ++v)
		b.setPlugged(Voice(v), p[plug_bd + v] >= 0.5f);
	g_asleep = false;
}

void takeSamples()
{
	const auto rom = [](int i) { return g_samples[i].empty() ? nullptr : g_samples[i].data(); };
	if (g->board)
		g->board->setSampleRoms({rom(0), rom(1), rom(2)});
	g_asleep = false;
}

// The CPU at once past its boot, its writes dropped (PluginProcessor.cpp warmStart)
void warmStart()
{
	auto &m = g->machine;
	m.powerOn();
	g_cpu.fill(0);
	g_running = g_started = false;
	g_macro = g_macroStep = 0;
	if (!g_rom)
		return;
	m.setTempoPot(p[tempo] / 10.0);
	m.setTotalAccentPot(p[accent] / 10.0);
	m.run(int(kWarmSeconds * Machine::kStateHz));
	m.takeMidiOutTimed();
}

void apply()
{
	if (!g_hits && !g->board) { // the first sound: its circuits settle on the stored knobs
		g->board = std::make_unique<VoiceBoard>();
		takeSamples();
		g_calDirty = true;
		applyBoard();
		g->board->prepare(g_rate);
	}
	if (!g_dirty)
		return;
	g_dirty = false;
	if (g->board)
		applyBoard();
	g_calDirty = false;
	g->machine.setTempoPot(p[tempo] / 10.0);
	g->machine.setTotalAccentPot(p[accent] / 10.0);
	const bool on = p[power] >= 0.5f;
	if (on == g_on)
		return;
	g_on = on;
	if (!on) {
		g_running = g_started = false;
		return;
	}
	g->machine.powerOn();
	g_latch.fill(0);
	g_cpu.fill(0);
	g_trig.fill(0);
	if (g->board)
		g->board->powerOn();
	g->power.switchedOn();
}

int strikeOf(int note) // PluginProcessor.cpp voiceOfNote
{
	switch (note) {
	case 35: case 36: return sBD;
	case 38: case 40: return sSD;
	case 41: case 43: return sLT;
	case 45: case 47: return sMT;
	case 48: case 50: return sHT;
	case 37: return sRS;
	case 39: return sHC;
	case 42: case 44: return sCH;
	case 46: return sOH;
	case 49: return sCR;
	case 51: return sRD;
	default: return -1;
	}
}

void struck(int strike, int velocity, int at)
{
	if (velocity <= 0)
		return;
	g_struck |= 1u << strike;
	if (g_hits)
		g->strikes.add(at, 1u << strike, velocity);
}

// A write of the CPU to the voicing board's latches; the firmware rewrites them on every scan, only a change does something
void cpuWrite(int reg, uint8_t value, int at)
{
	const uint8_t before = g_cpu[size_t(reg)];
	if (before == value)
		return;
	g_cpu[size_t(reg)] = value;
	uint8_t held = 0; // the triggers notes hold in this latch
	for (int v = 0; v < kVoices; ++v)
		held |= kTrigReg[v] == reg && g_trig[size_t(v)] > 0 ? uint8_t(1 << kTrigBit[v]) : uint8_t(0);
	setLatch(reg, uint8_t(value | held));
	if (reg < 9)
		return;
	for (int s = 0; s < kStrikes; ++s) {
		const int v = int(kVoiceOf[s]), bit = 1 << kTrigBit[v];
		if (kTrigReg[v] != reg || !(value & bit) || (before & bit))
			continue;
		if (kVoiceOf[s] == Voice::HH && (s == sCH) != ((value & kClosed) != 0))
			continue;
		struck(s, velocityOf(v, latch(kDac[v]) >> 1 & 63), at);
	}
}

void midi(std::initializer_list<uint8_t> bytes) { g->machine.midiIn(std::data(bytes), bytes.size()); }

// The song as the unit's MIDI clock (PluginProcessor.cpp runSync, without a position: DEViLBOX's song starts at the top). The
// firmware's sync mode is stepped with SHIFT + TEMPO MODE; a start and a stop stand kStopGap apart.
void runSync(int n)
{
	const bool want = p[sync] >= 0.5f;
	auto &m = g->machine;
	const int mode = m.iram(kSyncModeAddr) & 3;
	if (g_macro <= 0 && mode != (want ? 1 : 0) && !g_running && (want || mode == 1)) {
		g_macroStep = 0;
		g_macro = 1;
	}
	if (g_macro > 0 && (g_macro -= n) <= 0) {
		const double ms = g_rate / 1000.0;
		switch (g_macroStep++) {
		case 0: m.setKey(Key::Shift, true); g_macro = int(40 * ms); break;
		case 1: m.setKey(Key::TapeSync, true); g_macro = int(60 * ms); break;
		case 2: m.setKey(Key::TapeSync, false); g_macro = int(40 * ms); break;
		case 3: m.setKey(Key::Shift, false); g_macro = int(150 * ms); break;
		default: g_macro = 0; break;
		}
	}
	g_sinceTransport = std::min(g_sinceTransport + n, 1 << 20);
	const bool gap = g_sinceTransport >= int(kStopGap * g_rate);
	const bool go = want && g_songPlaying && mode == 1 && g_macro <= 0;
	if (go) {
		const double before = g_clock;
		g_clock += g_bpm / 60 / g_rate * 24 * n;
		if (!g_started) {
			// On a 16th, the clocks before it are not sent: the unit starts at its first step there
			const double sixteenth = std::ceil(before / 6 - 1e-9) * 6;
			if (!gap || (g_clock <= sixteenth && before > 0))
				return;
			midi({0xfa, 0xf8});
			g_started = true;
			g_sinceTransport = 0;
			return;
		}
		for (double c = std::floor(before) + 1; c <= g_clock; ++c)
			midi({0xf8});
		return;
	}
	if (g_started && gap) {
		midi({0xfc});
		g_started = false;
		g_sinceTransport = 0;
	}
}

void renderBoard(float *l, float *r, int n)
{
	if (g_asleep || !g->board) {
		std::fill_n(l, n, 0.0f);
		std::fill_n(r, n, 0.0f);
	} else {
		g->board->render(l, r, n);
	}
}

} // namespace

int lemus_create(double sampleRate, uint32_t)
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	g_rate = sampleRate;
	g_dirty = g_calDirty = g_on = true;
	g_hits = g_rom = g_running = g_asleep = g_songPlaying = g_started = false;
	g_latch.fill(0);
	g_cpu.fill(0);
	g_trig.fill(0);
	g_shown.fill(0);
	g_struck = 0;
	g_stateAcc = g_clock = 0;
	g_macro = g_macroStep = 0;
	g_sinceTransport = 1 << 20;
	for (auto &s : g_samples)
		s.clear();
	g = std::make_unique<Unit>();
	g->keys.prepare(sampleRate);
	g->power.prepare(sampleRate);
	return 0;
}

void lemus_destroy() { g.reset(); }

int lemus_set_rom(int index, const uint8_t *data, int size)
{
	if (index == 0) {
		if (!g->machine.setRom(data, size_t(size)))
			return -1;
		g_rom = true;
		warmStart();
		return 0;
	}
	if (index <= 3) {
		if (index < 1 || size != 32768)
			return -1;
		g_samples[index - 1].assign(data, data + size);
		takeSamples();
		return 0;
	}
	auto ram = std::make_unique<std::array<uint8_t, Machine::kRamSize>>();
	if (index != 4 || !factoryRam(data, size_t(size), *ram))
		return -1;
	// Only into a memory nobody has written to
	const auto &now = g->machine.ram();
	if (std::all_of(now.begin(), now.end(), [](uint8_t b) { return b == 0; })) {
		g->machine.setRam(ram->data(), ram->size());
		warmStart();
	}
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
	if (i >= key_1) {
		g->keys.set(i - key_1, v >= 0.5f);
		return;
	}
	g_dirty = true;
	g_calDirty = g_calDirty || i == age || i == bdpitch;
}

void lemus_note_on(int note, int velocity)
{
	apply();
	const int s = strikeOf(note);
	if (s < 0 || velocity <= 0 || !g_on)
		return;
	const int v = int(kVoiceOf[s]), reg = kTrigReg[v];
	setLatch(kDac[v], uint8_t(codeOf(v, velocity) << 1));
	if (kVoiceOf[s] == Voice::HH)
		setLatch(10, uint8_t((latch(10) & ~kClosed) | (s == sCH ? kClosed : 0)));
	if (!(latch(reg) >> kTrigBit[v] & 1))
		struck(s, velocity, 0);
	setLatch(reg, uint8_t(latch(reg) | 1u << kTrigBit[v]));
	g_trig[size_t(v)] = std::max(1, int(std::lround(0.002 * g_rate)));
}

void lemus_note_off(int) {} // a voice rings out
void lemus_all_notes_off() {}

void lemus_transport(float bpm, int playing)
{
	if (std::isfinite(bpm) && bpm > 0)
		g_bpm = bpm;
	if (playing && !g_songPlaying)
		g_clock = 0;
	g_songPlaying = playing != 0;
}

void lemus_play_hits(int on) { g_hits = on != 0; }
int lemus_strikes(uint32_t *out, int capacity) { return g->strikes.take(out, capacity); }
// The LEVEL knobs are straight within 1 % on the board
float lemus_hit_gain(int strike) { return p[plug_bd + int(kVoiceOf[strike])] >= 0.5f ? 0.0f : p[kLevelOf[strike]] / 10; }

void lemus_stage(float *left, float *right, int frames)
{
	const float volumeNow = p[volume] / kRenderVolume;
	for (float *x : {left, right})
		for (int i = 0; i < frames; ++i)
			x[i] *= volumeNow;
	PowerFade same = g->power;
	g->power.apply(g_on, left, frames);
	same.apply(g_on, right, frames);
}

void lemus_process(const float *, float *outL, float *outR, int frames)
{
	apply();
	auto &m = g->machine;
	g->keys.advance(frames, [&m](int k, bool down) { m.setKey(keyOf(k), down); });
	int done = 0;
	const auto renderTo = [&](int end) {
		if (end > done)
			renderBoard(outL + done, outR + done, end - done);
		done = std::max(done, end);
	};
	if (g_rom && g_on) {
		runSync(frames);
		g_stateAcc += frames * Machine::kStateHz / g_rate;
		const int states = int(g_stateAcc);
		g_stateAcc -= states;
		m.run(states);
	}
	// The CPU's writes and the ends of the notes' triggers, each at its own sample
	static const std::vector<Machine::VoiceWrite> none;
	const auto &writes = g_rom && g_on ? m.writes() : none;
	size_t w = 0;
	for (int at = 0; at < frames;) {
		int next = frames;
		for (; w < writes.size(); ++w) {
			const int when = std::min(frames - 1, int(double(writes[w].state) * g_rate / Machine::kStateHz));
			if (when > at) {
				next = std::min(next, when);
				break;
			}
			renderTo(at);
			cpuWrite(writes[w].reg, writes[w].value, at);
		}
		for (const int t : g_trig)
			if (t > 0)
				next = std::min(next, at + t);
		for (int v = 0; v < kVoices; ++v) {
			auto &t = g_trig[size_t(v)];
			if (t <= 0 || (t -= next - at) > 0)
				continue;
			renderTo(next);
			const uint8_t bit = uint8_t(1 << kTrigBit[v]);
			setLatch(kTrigReg[v], uint8_t((latch(kTrigReg[v]) & ~bit) | (g_cpu[size_t(kTrigReg[v])] & bit)));
		}
		at = next;
	}
	renderTo(frames);
	if (g_rom && g_on)
		for (const auto &b : m.takeMidiOutTimed()) {
			if (b.data == 0xfa || b.data == 0xfb)
				g_running = true;
			else if (b.data == 0xfc)
				g_running = false;
		}
	if (g->board) {
		g->board->spare(std::max(1, frames / 64));
		if (!g_asleep && g->board->asleep())
			g_asleep = true;
	}
	if (!g_hits) {
		PowerFade same = g->power;
		g->power.apply(g_on, outL, frames, false);
		same.apply(g_on, outR, frames, false);
	}
	for (int s = 0; s < kStrikes; ++s)
		g_shown[size_t(s)] = (g_struck >> s) & 1 ? int(0.08 * g_rate) : std::max(0, g_shown[size_t(s)] - frames);
	g_struck = 0;
}

uint32_t lemus_lamps()
{
	uint32_t bits = g_on && g_running ? 1u << kStrikes : 0u;
	for (int s = 0; s < kStrikes; ++s)
		bits |= g_on && g_shown[size_t(s)] > 0 ? 1u << s : 0u;
	return bits;
}

// The LEDs in eighths, so that the scan's ripple reports nothing; the digits as the BCD code, 15 dark
int lemus_levels(float *out, int capacity)
{
	constexpr int leds = int(Machine::Led::Count);
	const bool lit = g_on && g_rom;
	for (int i = 0; i < std::min(leds, capacity); ++i)
		out[i] = lit ? std::round(g->machine.ledLevel(Machine::Led(i)) * 8) / 8 : 0.0f;
	for (int d = 0; d < 3 && leds + d < capacity; ++d)
		out[leds + d] = lit ? float(g->machine.digit(d)) : 15.0f;
	const int mode = lit ? g->machine.iram(kSyncModeAddr) & 3 : 0;
	const float readings[2] = {float(mode), lit && mode == 0 ? float(g->machine.iram(kTempoAddr)) : -1.0f};
	for (int i = 0; i < 2 && leds + 3 + i < capacity; ++i)
		out[leds + 3 + i] = readings[i];
	return leds + 5;
}

int lemus_save_state(uint8_t *data, int capacity)
{
	const auto &ram = g->machine.ram();
	std::copy_n(ram.begin(), std::min(Machine::kRamSize, capacity), data);
	return Machine::kRamSize;
}

int lemus_load_state(const uint8_t *data, int size)
{
	if (size != Machine::kRamSize)
		return -1;
	g->machine.setRam(data, size_t(size));
	warmStart();
	return 0;
}
