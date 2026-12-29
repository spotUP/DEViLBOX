// The MS-20 behind lemus_abi.h. The parameter mapping, the settling on stored knobs and the folding of notes into the 37
// keys follow lemus machines/ms20/plugin/PluginProcessor.cpp (AGPL-3.0). Ours: a folded note also turns the SCALE switches,
// so it sounds where it is written as far as they reach (notes 24-96 from their 8' position), and a note let go and played
// again at the same instant fires the envelopes again. Lamp bits: 0 keyboard trigger, 1 modulation generator, 2 PEAK, 3 TRIG.
#include "../lemus_abi.h"
#include "ms20/core/machine.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <memory>

using namespace ms20;

namespace {

enum Param {
#define P(id, name, min, max, def, continuous) id,
#include "ms20_params.inc"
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
#include "ms20_params.inc"
#undef P
};
constexpr int kCables = kJacks - kFirstOutput; // cable values 1..kCables are the output jacks in patch.h order
static_assert(kNumParams - in_total_ext == kFirstOutput, "one row per input jack");
static_assert(kParams[in_total_ext].max == kCables + 1, "every output jack and the audio input");

constexpr int kFirstNote = 48;
constexpr float kPowerOffBelow = 0.5f; // upstream plugin: VOLUME's switch at the left end
// Keys up between two notes of one instant: until the keyboard trigger ends (trig.cir: C17 through R85 to IC13B's threshold, 8.6 ms
// after a long note). With HOLD up, envelope 2's gate is still on then, and a new strike needs the retrigger pulse, for which C43
// has to empty through R191 first (eg2.cir, 22 ms time constant): measured, 19 ms is enough and 18 ms is not.
constexpr double kHoldGapSeconds = 0.020;
constexpr int kWaitStep = 8; // samples between two looks at the trigger

std::unique_ptr<Machine> g_machine;
float p[kNumParams];
bool g_dirty = true;
bool g_started = false; // a note or a sample since create
bool g_noteHeld[128];
bool g_wanted[Machine::kKeys]; // keys as the notes ask for them; a press can wait for the trigger to end
int g_waited = -1;             // samples since the last key-up while a press has to wait, else -1
int g_keyOctave[Machine::kKeys]; // octaves the last note on each key was folded by
int g_octave = 0;                // octaves the SCALE switches are turned by now
double g_rate = 48000;

int keyOf(int note)
{
	int key = note - kFirstNote;
	while (key < 0)
		key += 12;
	while (key >= Machine::kKeys)
		key -= 12;
	return key;
}

int octaveOf(int note) { return (note - kFirstNote - keyOf(note)) / 12; }

// Only an oscillator that follows the keyboard is moved with it.
bool fromKeyboard(int jack)
{
	return p[jack] == 0 || int(p[jack]) == 1 + int(Jack::KbdCvOut) - kFirstOutput;
}

int scaleSwitch(int param, bool follows) { return std::clamp(int(p[param]) + (follows ? g_octave : 0), 0, 3); }

void apply()
{
	if (g_dirty) {
		g_dirty = false;
		const bool vco1Follows = fromKeyboard(in_vco_cv);
		const bool vco2Follows = p[in_vco2_cv] == 0 ? vco1Follows : fromKeyboard(in_vco2_cv);
		Controls c;
		std::memset(static_cast<void *>(&c), 0, sizeof c); // Machine::setControls compares bytes
		c.vco1Wave = Vco1Wave(int(p[vco1_wave]));
		c.vco1Pw = p[vco1_pw];
		c.vco1Scale = scaleSwitch(vco1_scale, vco1Follows);
		c.vco2Wave = Vco2Wave(int(p[vco2_wave]));
		c.vco2Pitch = p[vco2_pitch];
		c.vco2Scale = scaleSwitch(vco2_scale, vco2Follows);
		c.portamento = p[portamento];
		c.masterTune = p[master_tune];
		c.fmMg = p[fm_mg];
		c.fmEg1 = p[fm_eg1];
		c.vco1Level = p[vco1_level];
		c.vco2Level = p[vco2_level];
		c.hpfCutoff = p[hpf_cutoff];
		c.hpfPeak = p[hpf_peak];
		c.hpfMg = p[hpf_mg];
		c.hpfEg2 = p[hpf_eg2];
		c.lpfCutoff = p[lpf_cutoff];
		c.lpfPeak = p[lpf_peak];
		c.lpfMg = p[lpf_mg];
		c.lpfEg2 = p[lpf_eg2];
		c.mgWave = p[mg_wave];
		c.mgFreq = p[mg_freq];
		c.eg1Delay = p[eg1_delay];
		c.eg1Attack = p[eg1_attack];
		c.eg1Release = p[eg1_release];
		c.eg2Hold = p[eg2_hold];
		c.eg2Attack = p[eg2_attack];
		c.eg2Decay = p[eg2_decay];
		c.eg2Sustain = p[eg2_sustain];
		c.eg2Release = p[eg2_release];
		c.volume = p[volume];
		c.espLevel = p[esp_level];
		c.espLowCut = p[esp_lowcut];
		c.espHighCut = p[esp_highcut];
		c.espCvAdj = p[esp_cvadj];
		c.espThreshold = p[esp_threshold];
		g_machine->setControls(c);
		Patch cables;
		for (int j = 0; j < kFirstOutput; ++j) {
			const int from = int(p[in_total_ext + j]);
			if (from > 0)
				cables.connect(Jack(j), from <= kCables ? kFirstOutput + from - 1 : kHostInput);
		}
		g_machine->setPatch(cables);
		Manual m;
		m.wheel = p[wheel];
		m.momentary = p[momentary] >= 0.5f;
		g_machine->setManual(m);
		const auto rev = p[filter_rev] >= 0.5f ? Machine::FilterRev::Rev2 : Machine::FilterRev::Rev1;
		if (rev != g_machine->filterRev()) {
			g_machine->setFilterRev(rev);
			for (int k = 0; k < Machine::kKeys; ++k) // the new board has every key up, the machine still counts them as down
				if (g_machine->key(k)) {
					g_machine->setKey(k, false);
					g_machine->setKey(k, true);
				}
		}
		const bool on = p[volume] >= kPowerOffBelow;
		if (!g_started && !on)
			g_machine->powerOff();
		else if (g_started && on)
			g_machine->switchOn();
		else if (g_started)
			g_machine->switchOff();
	}
	if (!g_started) {
		g_started = true;
		g_machine->prepare(g_rate); // settles the circuit on the stored knobs, so they do not thump
	}
}

// The highest key sounds; with every key up the last pitch stays.
void followOctave()
{
	const int key = g_machine->soundingKey();
	if (key < 0 || g_keyOctave[key] == g_octave)
		return;
	g_octave = g_keyOctave[key];
	g_dirty = true;
	apply();
}

void pressWaiting()
{
	for (int k = 0; k < Machine::kKeys; ++k)
		if (g_wanted[k])
			g_machine->setKey(k, true);
	g_waited = -1;
	followOctave();
}

bool canStrikeAgain()
{
	return !g_machine->leds().kbd && (p[eg2_hold] <= 0 || g_waited >= kHoldGapSeconds * g_rate);
}

} // namespace

int lemus_create(double sampleRate, uint32_t seed)
{
	for (int i = 0; i < kNumParams; ++i)
		p[i] = kParams[i].def;
	std::fill(std::begin(g_noteHeld), std::end(g_noteHeld), false);
	std::fill(std::begin(g_wanted), std::end(g_wanted), false);
	std::fill(std::begin(g_keyOctave), std::end(g_keyOctave), 0);
	g_octave = 0;
	g_waited = -1;
	g_dirty = true;
	g_started = false;
	g_rate = sampleRate;
	g_machine = std::make_unique<Machine>();
	g_machine->setSeed(seed);
	return 0;
}

void lemus_destroy() { g_machine.reset(); }
int lemus_set_rom(int, const uint8_t *, int) { return -1; }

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
	g_dirty = true;
}

// The unit's keyboard has no velocity.
void lemus_note_on(int note, int)
{
	if (note < 0 || note > 127)
		return;
	apply();
	const int key = keyOf(note);
	g_noteHeld[note] = true;
	g_wanted[key] = true;
	g_keyOctave[key] = octaveOf(note);
	// A tracker lets a note go and plays the next at the same instant: the trigger would never end, and the notes would be tied.
	if (g_waited < 0 || g_machine->soundingKey() >= 0)
		pressWaiting();
}

void lemus_note_off(int note)
{
	if (note < 0 || note > 127 || !g_noteHeld[note])
		return;
	g_noteHeld[note] = false;
	const int key = keyOf(note);
	for (int n = 0; n < 128; ++n)
		if (g_noteHeld[n] && keyOf(n) == key) {
			g_keyOctave[key] = octaveOf(n);
			followOctave();
			return;
		}
	g_wanted[key] = false;
	g_machine->setKey(key, false);
	followOctave();
	g_waited = 0;
}

void lemus_all_notes_off()
{
	for (int n = 0; n < 128; ++n)
		lemus_note_off(n);
}

void lemus_process(const float *in, float *outL, float *outR, int frames)
{
	apply();
	for (int at = 0; at < frames;) {
		const int n = g_waited >= 0 ? std::min(kWaitStep, frames - at) : frames - at;
		g_machine->render(outL + at, n, in != nullptr ? in + at : nullptr);
		at += n;
		if (g_waited >= 0) {
			g_waited += n;
			if (canStrikeAgain())
				pressWaiting();
		}
	}
	std::copy(outL, outL + frames, outR);
}

uint32_t lemus_lamps()
{
	const Machine::Leds l = g_machine->leds();
	return (l.kbd ? 1u : 0u) | (l.mg ? 2u : 0u) | (l.espPeak ? 4u : 0u) | (l.espTrig ? 8u : 0u);
}

// No battery-backed memory.
int lemus_save_state(uint8_t *, int) { return 0; }
int lemus_load_state(const uint8_t *, int) { return -1; }
