// The TR-808 behind lemus_abi.h. The controls, the calibration, the pulses, the sync, POWER and the sleep follow lemus
// machines/tr808/plugin/PluginProcessor.cpp (AGPL-3.0). ROM 0 is the CPU's program (2048 bytes): with it the unit's own sequencer
// runs. Notes always strike the voices, as upstream.
// Two ways to play (lemus_play_hits): the voicing board live, or, for the audio thread, only the sequencer, the strikes and the
// end of the mixer, over hits the live board rendered before.
// Lamps: bits 0-15 the step LEDs, 16-19 BASIC VARIATION A, B, 1st PART, 2nd PART, 20 running, 21-31 a strike of each voice.
#include "../hit_player.h"
#include "../lemus_abi.h"
#include "../panel_keys.h"
#include "tr808/core/machine.h"
#include "tr808/core/revisions.h"
#include "tr808/core/trimmers.h"
#include "tr808/core/voiceboard.h"

#include <array>
#include <memory>

using namespace tr808;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "tr808_params.inc"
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
#include "tr808_params.inc"
#undef P
};

constexpr int kKeys = 18; // the steps, CLEAR, TAP
static_assert(kNumParams == key_1 + kKeys, "the keys are the last parameters");
constexpr int kAccentVelocity = 100;
constexpr int kLampVoices = 21;
constexpr float kRenderVolume = 7; // the hits are rendered at MASTER VOLUME's default

const std::pair<int, double Controls::*> kKnobs[] = {
	{ac_level, &Controls::accent}, {bd_level, &Controls::bdLevel}, {bd_tone, &Controls::bdTone}, {bd_decay, &Controls::bdDecay},
	{sd_level, &Controls::sdLevel}, {sd_tone, &Controls::sdTone}, {sd_snappy, &Controls::sdSnappy}, {lt_level, &Controls::ltLevel},
	{lt_tuning, &Controls::ltTuning}, {mt_level, &Controls::mtLevel}, {mt_tuning, &Controls::mtTuning}, {ht_level, &Controls::htLevel},
	{ht_tuning, &Controls::htTuning}, {rs_level, &Controls::rsLevel}, {cp_level, &Controls::cpLevel}, {cb_level, &Controls::cbLevel},
	{cy_level, &Controls::cyLevel}, {cy_tone, &Controls::cyTone}, {cy_decay, &Controls::cyDecay}, {oh_level, &Controls::ohLevel},
	{oh_decay, &Controls::ohDecay}, {ch_level, &Controls::chLevel}, {volume, &Controls::volume}};
constexpr int kLevelOf[kVoices] = {bd_level, sd_level, lt_level, mt_level, ht_level, rs_level, cp_level, cb_level, cy_level, oh_level, ch_level};
constexpr int kTrimParam[kTrimmers] = {tm_int, tm_tempo, tm_cp, tm_noise, tm_cb1, tm_cb2};

// Measured on the board (unaccented hits, 48 kHz): the loudness at 0, 1 .. 10 of each LEVEL knob against 10
constexpr float kLevels[kVoices][11] = {
	{0, .0299f, .0588f, .0870f, .1146f, .1415f, .2879f, .4332f, .5898f, .7719f, 1},
	{0, .0401f, .0789f, .1184f, .1561f, .1930f, .3927f, .5839f, .7235f, .8810f, 1},
	{0, .0363f, .0721f, .1078f, .1423f, .1770f, .3653f, .5418f, .7027f, .8587f, 1},
	{0, .0365f, .0724f, .1080f, .1430f, .1775f, .3656f, .5426f, .7036f, .8592f, 1},
	{0, .0367f, .0729f, .1084f, .1440f, .1784f, .3657f, .5399f, .7096f, .8616f, 1},
	{0, .0362f, .0719f, .1071f, .1420f, .1764f, .3635f, .5383f, .7020f, .8557f, 1},
	{0, .0373f, .0714f, .1085f, .1484f, .1860f, .3761f, .5272f, .6783f, .8252f, 1},
	{0, .0325f, .0671f, .0966f, .1288f, .1645f, .3290f, .5065f, .6720f, .8083f, 1},
	{0, .0490f, .0962f, .1434f, .1905f, .2317f, .4509f, .6429f, .7775f, .8889f, 1},
	{0, .0486f, .0956f, .1442f, .1890f, .2353f, .4582f, .6387f, .7788f, .9002f, 1},
	{0, .0575f, .1072f, .1629f, .2112f, .2513f, .5300f, .6717f, .7892f, .8480f, 1}};

// MASTER VOLUME (mix.cir: C19, VR1 50k A, C23, R77 into a virtual ground) as a filter over a mix made at another position:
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
		constexpr double pot = 50e3, r77 = 22e3, c = 1e-6, mid = 0.15;
		const double t = position / 10.0, share = t < 0.5 ? 2 * t * mid : mid + (t - 0.5) * 2 * (1 - mid);
		r2 = pot * share;
		const double a = (r2 + r77) * (pot - r2) + r2 * r77, b = (pot + r2 + r77) / c, e = 1 / (c * c);
		return {a * m_k * m_k + b * m_k + e, 2 * (e - a * m_k * m_k), a * m_k * m_k - b * m_k + e};
	}
	double m_k = 96000, m_r2From = 1, m_a1 = 0, m_a2 = 0, m_z1 = 0, m_z2 = 0;
	std::array<double, 3> m_from{}, m_b{1, 0, 0};
	bool m_same = true;
};

struct Unit {
	Machine machine;
	TempoClock clock;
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
bool g_dirty = true, g_calDirty = true, g_trimsDirty = true, g_asleep = false;
unsigned g_lastPulses = 0;
int g_cpuPulse = 0, g_midiPulse = 0;
uint16_t g_midiBits = 0, g_struck = 0;
bool g_pulseLevel = false;
double g_bpmKnob = 120;
std::array<int, kVoices> g_shown{}; // samples a voice's strike still lights its lamp

int serial() { return p[revision] >= 0.5f ? kFittedSerial : kEarlySerial; }

// What trimmer i sets: at the unit's own rotation the unit's own value (PluginProcessor.cpp unitTrims, trimValue)
double trimValue(int i, const TrimParts &parts)
{
	const auto cal = unitCalibration();
	const double targets[kTrimmers] = {Machine::kIrqSeconds, trimmerValue(Trimmer::TempoClock, 0.5, parts), cal.cpOffset,
	                                   cal.noiseRms, cal.cbHz1, cal.cbHz2};
	const double r = i == int(Trimmer::TempoClock) ? 0.5 : trimmerRotation(Trimmer(i), targets[i], parts);
	const double turned = p[kTrimParam[i]] / 10.0;
	if (std::abs(turned - r) < 1e-6 && (i == int(Trimmer::CpOffset) || (r > 0 && r < 1)))
		return targets[i];
	return trimmerValue(Trimmer(i), turned, parts);
}

Calibration calibration()
{
	const auto parts = TrimParts::forSerial(serial());
	auto cal = unitCalibration();
	for (const auto &[k, v] : revisionParts(serial()))
		cal.parts[k] = v;
	cal.lateSnare = cal.lateClap = p[revision] >= 0.5f;
	cal.cpOffset = trimValue(int(Trimmer::CpOffset), parts);
	cal.noiseRms = trimValue(int(Trimmer::Noise), parts);
	cal.cbHz1 = trimValue(int(Trimmer::Cowbell1), parts);
	cal.cbHz2 = trimValue(int(Trimmer::Cowbell2), parts);
	cal.parts["bd.p6"] = bdDecayPot(p[bddecaymax]);
	return cal;
}

Controls controls()
{
	Controls c;
	for (const auto &[i, field] : kKnobs)
		c.*field = p[i] / 10.0;
	c.lc = p[lc] >= 0.5f;
	c.mc = p[mc] >= 0.5f;
	c.hc = p[hc] >= 0.5f;
	c.cl = p[cl] >= 0.5f;
	c.ma = p[ma] >= 0.5f;
	return c;
}

void applyBoard()
{
	auto &b = *g->board;
	if (g_calDirty) {
		b.setCalibration(calibration());
	} else if (g_trimsDirty) {
		const auto parts = TrimParts::forSerial(serial());
		b.setTrims(trimValue(int(Trimmer::Cowbell1), parts), trimValue(int(Trimmer::Cowbell2), parts),
		           trimValue(int(Trimmer::Noise), parts), trimValue(int(Trimmer::CpOffset), parts));
		b.setBdDecayPot(bdDecayPot(p[bddecaymax]));
	}
	b.setControls(controls());
	for (int v = 0; v < kVoices; ++v)
		b.setPlugged(Voice(v), p[plug_bd + v] >= 0.5f);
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
	g_calDirty = g_trimsDirty = false;
	g->volume.set(p[volume]);

	const auto parts = TrimParts::forSerial(serial());
	auto &m = g->machine;
	m.setIntClock(trimValue(int(Trimmer::IntClock), parts), intClockLow(p[tm_int] / 10.0, parts));
	g_bpmKnob = std::abs(p[tm_tempo] - 5) < 1e-5f ? TempoClock::bpm(p[tempo] / 10.0, p[fine] / 10.0)
	                                              : TempoClock::bpm(p[tempo] / 10.0, p[fine] / 10.0, p[tm_tempo] / 10.0);
	m.setMode(Machine::Mode(int(p[mode])));
	m.setInstrument(int(p[instrument]));
	m.setAutoFill(Machine::AutoFill(int(p[autofill])));
	m.setVariation(Machine::Variation(int(p[variation])));
	m.setIfVariationB(p[ifvariation] >= 0.5f);
	m.setPrescale(int(p[prescale]));

	const bool on = p[power] >= 0.5f;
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
	g_cpuPulse = g_midiPulse = 0;
	g_midiBits = 0;
	g_pulseLevel = g_asleep = false;
	g_lastPulses = m.stepPulses();
}

uint16_t noteVoice(int note) // PluginProcessor.cpp noteVoice
{
	switch (note) {
	case 35: case 36: return kBitBD;
	case 37: case 75: return kBitRS;
	case 38: case 40: return kBitSD;
	case 39: case 70: return kBitCP;
	case 41: case 43: case 64: return kBitLT;
	case 45: case 47: case 63: return kBitMT;
	case 48: case 50: case 62: return kBitHT;
	case 42: case 44: return kBitCH;
	case 46: return kBitOH;
	case 49: case 57: return kBitCY;
	case 56: return kBitCB;
	default: return 0;
	}
}

void renderBoard(float *out, int n)
{
	if (g_asleep || !g->board)
		std::fill_n(out, n, 0.0f);
	else
		g->board->render(out, n);
}

} // namespace

int lemus_create(double sampleRate, uint32_t) // the noise has fixed seeds in the core
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	g_rate = sampleRate;
	g_dirty = g_calDirty = g_trimsDirty = g_on = true;
	g_hits = g_rom = g_tap = g_asleep = g_pulseLevel = g_wasSynced = false;
	g_cpuPulse = g_midiPulse = 0;
	g_midiBits = g_struck = 0;
	g_shown.fill(0);
	g = std::make_unique<Unit>();
	g->machine.writeFactoryRhythms(); // a new instance is a new 808
	g->machine.powerOn();
	g_lastPulses = g->machine.stepPulses();
	g->keys.prepare(sampleRate);
	g->song.prepare(sampleRate, 0.0019);
	g->power.prepare(sampleRate, 1.5);
	g->volume.prepare(sampleRate);
	return 0;
}

void lemus_destroy() { g.reset(); }

int lemus_set_rom(int index, const uint8_t *data, int size)
{
	if (index != 0 || !g->machine.setRom(data, size_t(size)))
		return -1;
	g->machine.powerOn();
	g_lastPulses = g->machine.stepPulses();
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
	g_calDirty = g_calDirty || i == revision;
	g_trimsDirty = g_trimsDirty || (i >= bddecaymax && i <= tm_cb2);
}

void lemus_note_on(int note, int velocity)
{
	apply();
	const uint16_t bit = noteVoice(note);
	if (bit == 0 || !g_on)
		return;
	// Notes in the same sample share a trigger, as voices on one step do
	if (g_midiPulse <= 0 || g_midiPulse < int(0.001 * g_rate) - 1)
		g_midiBits = 0;
	g_midiBits |= uint16_t(bit | (velocity >= kAccentVelocity ? kBitAC : 0));
	g_midiPulse = std::max(1, int(0.0012 * g_rate));
	g_pulseLevel = false;
}

void lemus_note_off(int) {} // a voice rings out
void lemus_all_notes_off() {}

void lemus_transport(float bpm, int playing) { g->song.song(bpm, playing != 0); }
void lemus_play_hits(int on) { g_hits = on != 0; }
int lemus_strikes(uint32_t *out, int capacity) { return g->strikes.take(out, capacity); }
float lemus_hit_gain(int voice) { return p[plug_bd + voice] >= 0.5f ? 0.0f : levelGain(kLevels[voice], p[kLevelOf[voice]]); }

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
		else if (k == 16)
			m.setClearKey(down);
		else
			g_tap = down;
	});
	const bool synced = g_on && p[sync] >= 0.5f && g->song.playing(), run = synced || p[::run] >= 0.5f;
	if (!synced || !g_wasSynced)
		g->song.stop();
	g_wasSynced = synced;

	const int mono = std::max(1, int(0.0012 * g_rate));
	uint16_t cpuSeen = 0;
	int done = 0;
	const auto renderTo = [&](int end) {
		if (end > done)
			renderBoard(outL + done, end - done);
		done = std::max(done, end);
	};
	for (int i = 0; i < frames; ++i) {
		bool edge = false;
		if (g_on) {
			const bool inside = g->clock.advance(1.0 / g_rate, g_bpmKnob, p[::run] >= 0.5f);
			const bool level = synced ? g->song.tick() : inside;
			if (g_rom) {
				m.setRun(run);
				m.setClock(level);
				m.setFillIn(g_tap);
				m.tick(g_rate);
				if (m.stepPulses() != g_lastPulses) {
					g_lastPulses = m.stepPulses();
					g_cpuPulse = mono;
					cpuSeen = 0;
					edge = true;
				}
			}
		}
		const bool midiEdge = g_midiPulse > 0 && !g_pulseLevel;
		if (midiEdge)
			edge = g_pulseLevel = true;
		if (!edge && g_cpuPulse <= 0 && g_midiPulse <= 0)
			continue;
		const uint16_t cpuBits = g_cpuPulse > 0 ? m.instrumentData() : 0, bits = uint16_t(cpuBits | (g_midiPulse > 0 ? g_midiBits : 0));
		const uint16_t fresh = uint16_t((cpuBits & ~cpuSeen) | (midiEdge ? g_midiBits : 0)), voices = fresh & (kBitAC - 1);
		cpuSeen |= cpuBits;
		if (voices != 0) {
			g_struck |= voices;
			if (g_hits)
				g->strikes.add(i, uint32_t(voices | (bits & kBitAC)));
		}
		renderTo(i);
		if (g->board)
			g->board->setLines(edge, bits);
		if (edge)
			g_asleep = false;
		if (g_cpuPulse > 0)
			--g_cpuPulse;
		if (g_midiPulse > 0 && --g_midiPulse == 0) {
			g_midiBits = 0;
			g_pulseLevel = false;
		}
		if (g_cpuPulse <= 0 && g_midiPulse <= 0) {
			renderTo(i + 1);
			if (g->board)
				g->board->setLines(false, 0);
		}
	}
	renderTo(frames);
	if (g->board && !g_asleep && g_cpuPulse == 0 && g_midiPulse == 0 && g->board->asleep())
		g_asleep = true;
	if (!g_hits) // the board has its own mute after POWER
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
		for (int l = 0; l < int(Machine::Led::Count); ++l)
			bits |= g->machine.led(Machine::Led(l)) > 0.3f ? 1u << (16 + l) : 0u;
		bits |= g->machine.running() ? 1u << 20 : 0u;
	}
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
	g_lastPulses = g->machine.stepPulses();
	return 0;
}
