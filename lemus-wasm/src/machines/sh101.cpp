// The SH-101 behind lemus_abi.h. The controls, the order in which the clock, the CPU and the synth board run, the sleep and the
// POWER switch follow lemus machines/sh101/plugin/PluginProcessor.cpp (AGPL-3.0). ROM 0 is the CPU's program (2048 bytes). Without
// it notes drive the synth board (core/voice_keys.h); with it they press the keys and the firmware plays (core/midi.h).
// Ours: a note beyond the keys and TRANSPOSE sounds where it is written (without the ROM: the key voltage goes on beyond the
// keys, so the glide and the filter follow it), the tracker's steps, and a gap when a note ends and the next starts at the same instant.
// Lamps: bit 0 GATE, bits 1-7 LOAD, PLAY, DOWN, U&D, UP, HOLD, KEY TRANSPOSE, bit 8 the MODULATOR's lamp.
#include "../lemus_abi.h"
#include "../panel_keys.h"
#include "sh101/core/lfo.h"
#include "sh101/core/midi.h"
#include "sh101/core/voice.h"
#include "sh101/core/voice_keys.h"

#include <algorithm>
#include <cmath>
#include <memory>
#include <vector>

using namespace sh101;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "sh101_params.inc"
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
#include "sh101_params.inc"
#undef P
};

constexpr int kButtons = int(Machine::Button::Count);
constexpr double kLevelDb = 10.75;       // PluginProcessor.h: the output at the project's level standard
constexpr double kReleaseSeconds = 0.015; // the firmware lets the gate go within this
constexpr double kPedalUpSeconds = 0.02;
constexpr double kStepsPerBeat[] = {1, 2, 3, 4, 6, 8};

struct Unit {
	Machine machine;
	Voice voice;
	Lfo lfo;
	KeyboardDriver keyboard;
	VoiceKeys voiceKeys;
	PanelKeys<kButtons> buttons;
};
std::unique_ptr<Unit> g;
float p[kNumParams];
double g_rate = 48000;
float g_gain = 1;
bool g_dirty = true, g_started = false, g_rom = false, g_on = true;
CpuLines g_lines;

// Notes
std::vector<int> g_held;    // in the order pressed
std::vector<int> g_waiting; // pressed, until the note before has let the gate go
int g_ties = 0;             // steps that joined at the same pitch: their notes' ends are still to come
int g_wait = 0;
int g_pedalUp = 0; // samples the HOLD pedal stays up after "all notes off"
int g_octaves[64]; // octaves each key code was folded by
bool g_foldChanged = false;
float g_bend = 0;

// Clock from the song
double g_beat = 0, g_bpm = 125;
bool g_playing = false;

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

void calibrate()
{
	Calibration c = Calibration::realUnit();
	c.osc.vcoTuneHz *= std::exp2(double(g_bend) / 12);
	g->voice.setCalibration(c);
}

void foldCodes()
{
	g_foldChanged = true;
	for (const int note : g_held) {
		const int code = VoiceKeys::kcvFor(note, int(p[transpose]));
		g_octaves[code] = (note - VoiceKeys::kLowestNote + 12 * int(p[transpose]) + 5 - code) / 12;
	}
}

void press(int note)
{
	if (g_rom)
		g->keyboard.noteOn(note);
	else
		g->voiceKeys.noteOn(note, Trigger(int(p[trigger])));
}

void lift(int note)
{
	g->keyboard.noteOff(note);
	g->voiceKeys.noteOff(note);
}

void pressWaiting()
{
	for (const int note : g_waiting)
		press(note);
	g_waiting.clear();
	g_wait = 0;
}

void letGo()
{
	g_held.clear();
	g_waiting.clear();
	g_ties = 0;
	g->keyboard.allNotesOff();
	g->voiceKeys.allNotesOff();
	g_wait = int((g_rom ? kReleaseSeconds : VoiceKeys::kGapSeconds) * g_rate);
}

void pedal(bool down)
{
	g->machine.setHoldPedal(down);
	g->voiceKeys.setPedal(down);
}

void switchOn()
{
	g->machine.powerOn();
	g->voice.reset();
	g->voice.powerOn();
	g->lfo.prepare(g_rate);
	g->voiceKeys.reset();
	g_lines = {};
}

void switchOff()
{
	g->voice.powerOff();
	letGo();
	g->keyboard = {};
	g->voiceKeys.reset();
	for (int k = 0; k < Machine::kKeys; ++k)
		g->machine.setKey(k, false);
	for (int b = 0; b < kButtons; ++b)
		g->machine.setButton(Machine::Button(b), false);
}

void apply()
{
	if (g_dirty) {
		g_dirty = false;
		Controls c;
		c.lfoRate = knob(lfo_rate);
		c.lfoWave = LfoWave(int(p[lfo_wave]));
		c.vcoMod = knob(vco_mod);
		c.pulseWidth = knob(pulse_width);
		c.pwmSource = PwmSource(int(p[pwm_source]));
		c.pulseLevel = knob(pulse_level);
		c.sawLevel = knob(saw_level);
		c.subLevel = knob(sub_level);
		c.noiseLevel = knob(noise_level);
		c.subMode = SubMode(int(p[sub_mode]));
		c.vcfFreq = knob(cutoff);
		c.vcfRes = knob(resonance);
		c.vcfEnv = knob(vcf_env);
		c.vcfMod = knob(vcf_mod);
		c.vcfKybd = knob(vcf_kybd);
		c.vcaMode = VcaMode(int(p[vca_mode]));
		c.attack = knob(attack);
		c.decay = knob(decay);
		c.sustain = knob(sustain);
		c.release = knob(release);
		c.trigger = Trigger(int(p[trigger]));
		c.volume = knob(volume);
		c.tune = knob(tune) + 0.5;
		c.portamento = knob(portamento);
		c.portaMode = PortaMode(int(p[porta_mode]));
		c.bendVco = knob(bend_vco);
		c.bendVcf = knob(bend_vcf);
		c.lfoModDepth = knob(lfo_mod_depth);
		g->voice.setControls(c);
		g->lfo.setRate(c.lfoRate);
		g->lfo.setWave(c.lfoWave);
		Performance bend;
		bend.bend = p[bender];
		bend.modPush = p[mod_push];
		g->voice.setPerformance(bend);
		g->machine.setRange(Range(int(p[range])));
		g->machine.setTrigger(c.trigger);
		if (g_pedalUp == 0)
			pedal(p[hold_pedal] >= 0.5f);
		foldCodes();
		wake();
		if (!g_started) { // settles the circuit on the stored sliders; a new unit has been on a while
			g_started = true;
			g->voice.prepare(g_rate);
			g->voice.settlePower();
			g->lfo.prepare(g_rate);
			g->voiceKeys.prepare(g_rate);
			g->buttons.prepare(g_rate);
		}
		const bool on = p[power] >= 0.5f;
		if (on != g_on) {
			g_on = on;
			if (on)
				switchOn();
			else
				switchOff();
		}
	}
}

// PluginProcessor.cpp renderVoice
void renderVoice(float *out, int n, const ModFrame *mod)
{
	if (g_asleep) {
		std::fill_n(out, n, 0.0f);
		return;
	}
	g->voice.render(out, n, mod);
	float peak = 0;
	for (int i = 0; i < n; ++i)
		peak = std::max(peak, std::abs(out[i]));
	if (g_lines.gate || g->voice.powering() || g->voice.poweringDown() || peak > 1e-6f) {
		g_quiet = 0;
		return;
	}
	const auto now = g->voice.probe();
	if (g_quiet == 0)
		g_quietFrom = now;
	g_quiet += n;
	if (g_quiet < int(0.1 * g_rate))
		return;
	if (std::abs(now.env - g_quietFrom.env) > 1e-6 || std::abs(now.vca - g_quietFrom.vca) > 1e-8 ||
	    std::abs(now.cvVolts - g_quietFrom.cvVolts) > 1e-5) {
		g_quietFrom = now;
		g_quiet = n;
		return;
	}
	g_asleep = true;
}

bool tickKeys()
{
	const auto panel = Transpose(int(p[transpose]));
	if (g_rom) {
		g->keyboard.tick(g->machine, panel);
		return false;
	}
	return g->voiceKeys.tick(Range(int(p[range])), Trigger(int(p[trigger])), panel);
}

CpuLines linesNow()
{
	if (g_rom)
		return g->machine.lines();
	CpuLines l = g->voiceKeys.lines();
	l.kcv += 12 * g_octaves[l.kcv & 63];
	return l;
}

bool songClock()
{
	if (!g_playing)
		return false;
	const double phase = g_beat * kStepsPerBeat[int(p[sync_clock])];
	g_beat += g_bpm / 60 / g_rate;
	return phase - std::floor(phase) < 0.5;
}

} // namespace

int lemus_create(double sampleRate, uint32_t) // the noise has a fixed seed in the core
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	g_rate = sampleRate;
	g_gain = float(std::pow(10.0, kLevelDb / 20));
	g_dirty = true;
	g_started = g_rom = false;
	g_on = true;
	g_lines = {};
	g_held.clear();
	g_waiting.clear();
	g_ties = g_wait = g_pedalUp = 0;
	std::fill(std::begin(g_octaves), std::end(g_octaves), 0);
	g_bend = 0;
	g_beat = 0;
	g_playing = false;
	wake();
	g = std::make_unique<Unit>();
	g->machine.writeSequence({});
	g->machine.powerOn();
	calibrate();
	return 0;
}

void lemus_destroy() { g.reset(); }

int lemus_set_rom(int index, const uint8_t *data, int size)
{
	if (index != 0 || !g->machine.setRom(data, size_t(size)))
		return -1;
	letGo();
	g->machine.setHoldPedal(p[hold_pedal] >= 0.5f);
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
	if (i >= btn_load && i <= btn_key_transpose)
		g->buttons.set(i - btn_load, p[i] >= 0.5f);
	else
		g_dirty = true;
}

// The unit's keyboard has no velocity, and its glide is PORTAMENTO's: a hammer is a slide here.
void lemus_note_step(int note, int, int mode)
{
	if (note < 0 || note > 127)
		return;
	apply();
	if (!g_on)
		return;
	if (mode != 0 && !g_held.empty()) {
		if (g_held.back() == note) {
			++g_ties;
			return;
		}
		pressWaiting();
		press(note);
		for (const int old : g_held)
			lift(old);
		g_held.assign(1, note);
		g_ties = 0;
		foldCodes();
		return;
	}
	g_held.erase(std::remove(g_held.begin(), g_held.end(), note), g_held.end());
	g_held.push_back(note);
	g_ties = 0;
	foldCodes();
	if (g_wait > 0)
		g_waiting.push_back(note);
	else
		press(note);
}

void lemus_note_on(int note, int velocity) { lemus_note_step(note, velocity, 0); }

void lemus_note_off(int note)
{
	const auto it = std::find(g_held.begin(), g_held.end(), note);
	if (it == g_held.end())
		return;
	if (g_ties > 0 && g_held.back() == note) {
		--g_ties;
		return;
	}
	pressWaiting();
	g_held.erase(it);
	foldCodes();
	lift(note);
	// A tracker lets a note go and plays the next at the same instant: without a gap the two would be one long gate
	if (g_held.empty())
		g_wait = int((g_rom ? kReleaseSeconds : VoiceKeys::kGapSeconds) * g_rate);
}

void lemus_all_notes_off()
{
	letGo();
	pedal(false);
	g_pedalUp = int(kPedalUpSeconds * g_rate);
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
	ModFrame mod[kLemusBlock];
	if (!g_on) {
		std::fill_n(outL, frames, 0.0f);
		if (g->voice.poweringDown()) {
			for (int i = 0; i < frames; ++i) {
				const auto lfo = g->lfo.tick();
				mod[i] = {lfo.tri, lfo.square};
			}
			renderVoice(outL, frames, mod);
		}
	} else {
		g->buttons.advance(frames, [](int b, bool down) { g->machine.setButton(Machine::Button(b), down); });
		int done = 0;
		for (int i = 0; i < frames; ++i) {
			if (g_pedalUp > 0 && --g_pedalUp == 0)
				pedal(p[hold_pedal] >= 0.5f);
			if (g_wait > 0 && (--g_wait == 0 || (g_rom && !g->machine.lines().gate)))
				pressWaiting();
			bool changed = tickKeys() || g_foldChanged;
			g_foldChanged = false;
			const auto lfo = g->lfo.tick();
			mod[i] = {lfo.tri, lfo.square};
			if (g_rom) {
				g->machine.setClock(p[sync] >= 0.5f ? songClock() : lfo.square);
				changed = g->machine.tick(g_rate) || changed;
			}
			if (!changed)
				continue;
			if (i > done)
				renderVoice(outL + done, i - done, mod + done);
			done = i;
			const CpuLines lines = linesNow();
			if (lines.gate != g_lines.gate || lines.kcv != g_lines.kcv || lines.range != g_lines.range || lines.portaOff != g_lines.portaOff)
				wake();
			g_lines = lines;
			g->voice.setLines(lines);
			g->lfo.setClkRst(lines.clkRst);
		}
		if (frames > done)
			renderVoice(outL + done, frames - done, mod + done);
	}
	for (int i = 0; i < frames; ++i)
		outL[i] *= g_gain;
	std::copy(outL, outL + frames, outR);
}

uint32_t lemus_lamps()
{
	uint32_t bits = g_on && g_lines.gate ? 1u : 0u;
	if (g_on && g_rom)
		for (int l = 0; l < int(Machine::Led::Count); ++l)
			bits |= g->machine.ledOn(Machine::Led(l)) ? 2u << l : 0u;
	return g_on && g->lfo.current().square ? bits | 256u : bits;
}

// The sequence only: the other bytes of the CPU's RAM change with every key scan.
int lemus_save_state(uint8_t *data, int capacity)
{
	const auto ram = g->machine.ram();
	std::copy_n(ram.begin() + Machine::kSequenceStart, std::min(Machine::kMaxSteps, capacity), data);
	return Machine::kMaxSteps;
}

int lemus_load_state(const uint8_t *data, int size)
{
	if (size != Machine::kMaxSteps)
		return -1;
	auto ram = g->machine.ram();
	std::copy_n(data, size, ram.begin() + Machine::kSequenceStart);
	ram[Machine::kPointer] = Machine::kPointer; // before the first step
	g->machine.setRam(ram.data(), ram.size());
	g->machine.powerOn();
	return 0;
}
