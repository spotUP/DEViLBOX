// The TR-606 behind lemus_abi.h. The controls, the trimmers, the pulses, the sync, POWER and the sleep follow lemus
// machines/tr606/plugin/PluginProcessor.cpp and Service.h (AGPL-3.0). ROM 0 is the CPU's program (2048 bytes): with it the unit's
// own sequencer runs. Notes always strike the voices, as upstream.
// Two ways to play (lemus_play_hits): the voice board live, or, for the audio thread, only the sequencer, the strikes and the end
// of the mixer, over hits the live board rendered before.
// Lamps: bits 0-15 the step LEDs, 16 and 17 PATTERN GROUP I and II, 18 running, 19-25 a strike of each voice.
#include "../hit_player.h"
#include "../lemus_abi.h"
#include "../panel_keys.h"
#include "tr606/core/machine.h"
#include "tr606/core/tempo.h"
#include "tr606/core/voiceboard.h"
#include "tr606/plugin/Service.h"

#include <array>
#include <memory>
#include <vector>

using namespace tr606;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "tr606_params.inc"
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
#include "tr606_params.inc"
#undef P
};

constexpr int kKeys = 20; // the steps, CLEAR, FUNCTION, GROUP, TAP
static_assert(kNumParams == key_1 + kKeys, "the keys are the last parameters");
constexpr int kAccentVelocity = 100, kLampVoices = 19;
constexpr double kTriggerSeconds = 0.00115;
constexpr float kRenderVolume = 7; // the hits are rendered at VOLUME's default

const std::pair<int, double Controls::*> kKnobs[] = {
	{ac_level, &Controls::accent}, {bd_level, &Controls::bdLevel}, {sd_level, &Controls::sdLevel}, {tom_level, &Controls::tomLevel},
	{cy_level, &Controls::cyLevel}, {hh_level, &Controls::hatLevel}, {volume, &Controls::volume}};
constexpr int kLevelOf[kVoices] = {bd_level, sd_level, tom_level, tom_level, cy_level, hh_level, hh_level};
// MODE in panel order, clockwise
constexpr Machine::Mode kModes[] = {Machine::Mode::TrackWrite, Machine::Mode::TrackPlay, Machine::Mode::PatternPlay, Machine::Mode::PatternWrite};
// What a stopped CPU holds on the voices' lines, also without its ROM (docs/firmware.md, Timing)
constexpr uint16_t kIdleLines = kBitCY | kBitHT | kBitBD | kBitAC;

// How loud each voice is at its LEVEL knob's 0, 1 ... 10, against 10, measured on the board
constexpr float kLevels[kVoices][11] = {
	{0.0001f, 0.1022f, 0.1908f, 0.2725f, 0.3518f, 0.4325f, 0.5179f, 0.6118f, 0.7189f, 0.8452f, 1.0000f}, // BD
	{0.0002f, 0.1781f, 0.2791f, 0.3540f, 0.4194f, 0.4831f, 0.5504f, 0.6262f, 0.7171f, 0.8342f, 1.0000f}, // SD
	{0.0000f, 0.1061f, 0.1863f, 0.2558f, 0.3222f, 0.3909f, 0.4668f, 0.5552f, 0.6640f, 0.8050f, 1.0000f}, // LT
	{0.0000f, 0.1061f, 0.1863f, 0.2557f, 0.3221f, 0.3908f, 0.4667f, 0.5552f, 0.6639f, 0.8050f, 1.0000f}, // HT
	{0.0001f, 0.0976f, 0.1563f, 0.2040f, 0.2505f, 0.3014f, 0.3623f, 0.4406f, 0.5491f, 0.7139f, 1.0000f}, // CY
	{0.0001f, 0.0830f, 0.1467f, 0.2031f, 0.2589f, 0.3189f, 0.3883f, 0.4739f, 0.5868f, 0.7473f, 1.0000f}, // OH
	{0.0003f, 0.0831f, 0.1468f, 0.2032f, 0.2590f, 0.3191f, 0.3885f, 0.4741f, 0.5869f, 0.7474f, 1.0000f}, // CH
};

// VOLUME (mix.cir: C87, VR8 50k A, C83, R191 into a virtual ground) as a filter over a mix made at another position:
// H(s) = R2 s^2 / (A s^2 + B s + 1/C^2), and the filter is H now over H then.
class VolumeStage {
public:
	void prepare(double rate)
	{
		m_k = 2 * rate;
		m_from = denominator(kRenderVolume, m_r2From);
		m_z1 = m_z2 = 0;
		set(kRenderVolume);
	}
	void set(float position)
	{
		double r2;
		const auto d = denominator(position, r2);
		const double g = r2 / m_r2From / d[0];
		for (int i = 0; i < 3; ++i)
			m_b[i] = g * m_from[i];
		m_a1 = d[1] / d[0];
		m_a2 = d[2] / d[0];
		m_same = position == kRenderVolume;
	}
	void apply(float *x, int n)
	{
		if (m_same && std::abs(m_z1) < 1e-9 && std::abs(m_z2) < 1e-9)
			return;
		for (int i = 0; i < n; ++i) {
			const double in = x[i], out = m_b[0] * in + m_z1;
			m_z1 = m_b[1] * in - m_a1 * out + m_z2;
			m_z2 = m_b[2] * in - m_a2 * out;
			x[i] = float(out);
		}
	}

private:
	std::array<double, 3> denominator(float position, double &r2) const
	{
		constexpr double pot = 50e3, r191 = 22e3, c = 2.2e-6, mid = 0.15;
		const double t = position / 10.0, share = t < 0.5 ? 2 * t * mid : mid + (t - 0.5) * 2 * (1 - mid);
		r2 = pot * share;
		const double a = (r2 + r191) * (pot - r2) + r2 * r191, b = (pot + r2 + r191) / c, e = 1 / (c * c);
		return {a * m_k * m_k + b * m_k + e, 2 * (e - a * m_k * m_k), a * m_k * m_k - b * m_k + e};
	}
	double m_k = 96000, m_r2From = 1, m_a1 = 0, m_a2 = 0, m_z1 = 0, m_z2 = 0;
	std::array<double, 3> m_from{}, m_b{1, 0, 0};
	bool m_same = true;
};

struct Unit {
	Machine machine;
	TempoOsc clock;
	PanelKeys<kKeys> keys;
	SongSync song;
	PowerFade power;
	Strikes strikes;
	VolumeStage volume;
	std::unique_ptr<VoiceBoard> board; // none while hits play
};
std::unique_ptr<Unit> g;
float p[kNumParams];
double g_rate = 48000;
bool g_hits = false, g_rom = false, g_on = true, g_tap = false, g_wasSynced = false;
bool g_dirty = true, g_calDirty = true, g_asleep = false;
int g_midiPulse = 0;
uint16_t g_midiBits = 0, g_lines = 0xffff, g_struck = 0;
bool g_trigger = false;
std::array<int, kVoices> g_shown{}; // samples a voice's strike still lights its lamp

void applyBoard()
{
	auto &b = *g->board;
	if (g_calDirty) {
		auto cal = unitCalibration();
		cal.tm3 = p[tm3] / 10.0;
		b.setCalibration(cal);
	}
	Controls c;
	for (const auto &[i, field] : kKnobs)
		c.*field = p[i] / 10.0;
	b.setControls(c);
	g_asleep = false;
}

void apply()
{
	if (!g_hits && !g->board) { // the first sound: its circuits settle on the stored knobs
		g->board = std::make_unique<VoiceBoard>();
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
	g->volume.set(std::max(p[volume], 0.01f));

	// At their factory trims the clocks are exactly the constants the board runs at (setService)
	const auto off = [](int i) { return p[i] != kParams[i].def; };
	auto &m = g->machine;
	m.setIntClock(off(tm1) ? service::intClockSeconds(p[tm1] / 10.0) : Machine::kIrqSeconds);
	m.setCpuClock(off(t1) ? service::cpuHz(p[t1] / 10.0) : service::kCpuHz);
	g->clock.setFixedOhms(off(tm2) ? service::tempoFixedOhms(p[tm2] / 10.0) : TempoOsc::kFixedOhms);
	m.setMode(kModes[int(p[mode])]);
	m.setInstrument(int(p[instrument]));
	m.setPrescale(int(p[scale]));

	const bool on = p[volume] > 0;
	if (on == g_on)
		return;
	g_on = on;
	if (!on)
		return;
	m.powerOn();
	if (g->board) {
		g->board->coldStart();
		g->board->setLines(false, 0);
	}
	g->power.switchedOn();
	g_midiPulse = 0;
	g_midiBits = 0;
	g_lines = 0xffff;
	g_trigger = g_asleep = false;
}

uint16_t noteVoice(int note) // PluginProcessor.cpp noteVoice
{
	switch (note) {
	case 35: case 36: return kBitBD;
	case 37: case 38: case 40: return kBitSD;
	case 41: case 43: case 45: return kBitLT;
	case 47: case 48: case 50: return kBitHT;
	case 49: case 51: case 52: case 55: case 57: case 59: return kBitCY;
	case 46: return kBitOH;
	case 42: case 44: return kBitCH;
	default: return 0;
	}
}

void renderBoard(float *out, int n, const uint8_t *pulses)
{
	if (g_asleep || !g->board)
		std::fill_n(out, n, 0.0f);
	else
		g->board->render(out, n, pulses);
}

} // namespace

int lemus_create(double sampleRate, uint32_t) // the noise has fixed seeds in the core
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	g_rate = sampleRate;
	g_dirty = g_calDirty = g_on = true;
	g_hits = g_rom = g_tap = g_asleep = g_trigger = g_wasSynced = false;
	g_midiPulse = 0;
	g_midiBits = g_struck = 0;
	g_lines = 0xffff;
	g_shown.fill(0);
	g = std::make_unique<Unit>();
	g->machine.writeFactoryRhythms(); // a new instance holds the owner's manual's rhythms
	g->machine.powerOn();
	g->keys.prepare(sampleRate);
	g->song.prepare(sampleRate, 1.15 * Machine::kIrqSeconds);
	g->power.prepare(sampleRate);
	g->volume.prepare(sampleRate);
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
	g_calDirty = g_calDirty || i == tm3;
}

void lemus_note_on(int note, int velocity)
{
	apply();
	const uint16_t bit = noteVoice(note);
	if (bit == 0 || !g_on)
		return;
	// Notes in the same sample share a trigger, as voices on one step do
	const int pulse = std::max(1, int(kTriggerSeconds * g_rate));
	if (g_midiPulse < pulse)
		g_midiBits = 0;
	g_midiBits |= uint16_t(bit | (velocity >= kAccentVelocity ? kBitAC : 0));
	g_midiPulse = pulse;
}

void lemus_note_off(int) {} // a voice rings out
void lemus_all_notes_off() {}

void lemus_transport(float bpm, int playing) { g->song.song(bpm, playing != 0); }
void lemus_play_hits(int on) { g_hits = on != 0; }
int lemus_strikes(uint32_t *out, int capacity) { return g->strikes.take(out, capacity); }
float lemus_hit_gain(int voice) { return levelGain(kLevels[voice], p[kLevelOf[voice]]); }

void lemus_stage(float *left, float *right, int frames)
{
	g->volume.apply(left, frames);
	g->power.apply(g_on, left, frames);
	std::copy_n(left, frames, right);
}

void lemus_process(const float *, float *outL, float *outR, int frames)
{
	apply();
	auto &m = g->machine;
	g->keys.advance(frames, [&m](int k, bool down) {
		if (k < 16)
			m.setStepKey(k, down);
		else if (k < 19) // Machine::Key: Clear, Bar (FUNCTION), Group
			m.setKey(Machine::Key(k - 16), down);
		else
			g_tap = down;
	});
	const bool synced = g_on && p[sync] >= 0.5f && g->song.playing(), run = synced || p[::run] >= 0.5f;
	if (!synced || !g_wasSynced)
		g->song.stop();
	g_wasSynced = synced;

	// The oscillator's pulses reach the open hat's shut-off, whoever clocks the CPU
	static std::array<uint8_t, kLemusBlock> pulses;
	int done = 0;
	const auto renderTo = [&](int end) {
		if (end > done)
			renderBoard(outL + done, end - done, pulses.data() + done);
		done = std::max(done, end);
	};
	for (int i = 0; i < frames; ++i) {
		const bool inside = g_on && g->clock.advance(1.0 / g_rate, p[tempo] / 10.0);
		pulses[size_t(i)] = g_on && g->clock.pulsed() ? 1 : 0;
		const bool level = synced ? g->song.tick() : inside;
		if (g_rom && g_on) {
			using S = Machine::Status;
			m.setStatus(S::Run, run);
			m.setStatus(S::Clock, level);
			m.setStatus(S::Tap, g_tap);
			m.tick(g_rate);
		}
		// The CPU's ports; a note's own trigger takes them over for its pulse with its voices' lines, keeping the CPU's step if
		// it fires one at the same time
		uint16_t lines = !g_on ? 0 : g_rom ? m.instrumentData() : kIdleLines;
		bool trigger = g_rom && g_on && m.triggerLevel();
		const bool cpuFires = trigger;
		if (g_midiPulse > 0) {
			lines = uint16_t(g_midiBits | (cpuFires ? lines : 0));
			trigger = true;
			--g_midiPulse;
		}
		if (lines == g_lines && trigger == g_trigger)
			continue;
		// The voices whose line and trigger are both up from here on
		const uint16_t before = g_trigger ? g_lines : 0, now = trigger ? lines : 0, voices = uint16_t(now & ~before & (kBitAC - 1));
		if (voices != 0) {
			g_struck |= voices;
			if (g_hits)
				g->strikes.add(i, uint32_t(voices | (lines & kBitAC)));
		}
		renderTo(i);
		if (g->board)
			g->board->setLines(trigger, lines);
		if (trigger)
			g_asleep = false;
		g_lines = lines;
		g_trigger = trigger;
	}
	renderTo(frames);
	if (g->board && !g_asleep && g_midiPulse == 0 && !g_trigger && g->board->asleep())
		g_asleep = true;
	if (!g_hits)
		g->power.apply(g_on, outL, frames, false);
	for (int v = 0; v < kVoices; ++v)
		g_shown[size_t(v)] = (g_struck >> v) & 1 ? int(0.08 * g_rate) : std::max(0, g_shown[size_t(v)] - frames);
	g_struck = 0;
	std::copy_n(outL, frames, outR);
}

uint32_t lemus_lamps()
{
	uint32_t bits = 0;
	if (g_on && g_rom) {
		for (int s = 0; s < 16; ++s)
			bits |= g->machine.stepLed(s) > 0.3f ? 1u << s : 0u;
		for (int l = 0; l < 2; ++l)
			bits |= g->machine.groupLed(l) > 0.5f ? 1u << (16 + l) : 0u;
	}
	if (g_on && g_rom && (p[::run] >= 0.5f || g_wasSynced))
		bits |= 1u << 18;
	for (int v = 0; v < kVoices; ++v)
		bits |= g_on && g_shown[size_t(v)] > 0 ? 1u << (kLampVoices + v) : 0u;
	return bits;
}

// The rhythm memory, two 4-bit words in a byte
int lemus_save_state(uint8_t *data, int capacity)
{
	const auto &ram = g->machine.ram();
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
	g->machine.setRam(ram.data(), ram.size());
	g->machine.powerOn();
	return 0;
}
