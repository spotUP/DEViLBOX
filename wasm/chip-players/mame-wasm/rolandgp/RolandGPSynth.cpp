// License: GPL-2.0-or-later (uses upstream/pcm.cpp of Nuked-SC55, Copyright (C) 2021, 2024 nukeykt)
/**
 * RolandGPSynth - plays notes on Nuked-SC55's Roland TC6116 "GP" (upstream/, unchanged), set up as in a JV-880.
 *
 * The chip has 28 voices that play delta-coded samples from the wave memory. Each has a pitch, two volume
 * envelopes, a filter with an envelope of its own, a left and right level and two effect sends. An envelope
 * register holds one target and one speed: the program of the instrument wrote the next pair at each segment.
 * This file does that work and nothing else. All sound comes from PCM_Update().
 *
 * The delay lengths of the reverb are our own: Roland's are in the control ROM, which is not used here.
 */

#include "mcu.h"
#include "pcm.h"

#include <emscripten/bind.h>
#include <algorithm>
#include <array>
#include <cmath>

namespace {

constexpr double CHIP_RATE = 32000.0;
constexpr int VOICES = 28;
constexpr uint32_t ROM_SIZE = 0x200000;
constexpr int CHORUS_AT = 14336; // effect memory: the reverb below, the chorus line above

enum Param {
	P_VOLUME, P_BANK, P_START_COARSE, P_START_FINE, P_LOOP_COARSE, P_LOOP_FINE, P_END_COARSE, P_END_FINE,
	P_LOOP_MODE, P_REVERSE, P_ROOT_KEY, P_TRANSPOSE, P_FINE_TUNE,
	P_ATTACK_SPEED, P_ATTACK_CURVE, P_DECAY_SPEED, P_DECAY_CURVE, P_SUSTAIN_LEVEL, P_RELEASE_SPEED, P_RELEASE_CURVE,
	P_LEVEL2, P_LEVEL2_SPEED, P_LEVEL2_CURVE,
	P_FILTER_MODE, P_CUTOFF_START, P_CUTOFF, P_CUTOFF_SPEED, P_CUTOFF_CURVE, P_RESONANCE,
	P_VOLUME_LEFT, P_VOLUME_RIGHT, P_REVERB_SEND, P_CHORUS_SEND,
	P_REVERB_LEVEL, P_REVERB_DECAY, P_REVERB_SIZE, P_REVERB_DAMPING, P_REVERB_INPUT_DAMPING,
	P_CHORUS_LEVEL, P_CHORUS_RATE, P_CHORUS_DEPTH, P_CHORUS_DELAY, P_CHORUS_FEEDBACK, P_CHORUS_INPUT_DAMPING,
	P_EFFECT_LINK, P_COUNT
};

// min, max, value at start. The same numbers are in CHIP_SYNTH_DEFS.MAMERolandGP (rolandGpRealEngine.test.ts compares the ends)
constexpr float RANGE[P_COUNT][3] = {
	{ 0, 1, 0.8f }, { 0, 3, 2 }, { 0, 255, 249 }, { 0, 4095, 1248 }, { 0, 255, 251 }, { 0, 4095, 2296 }, { 0, 255, 251 }, { 0, 4095, 2512 },
	{ 0, 1, 0 }, { 0, 1, 0 }, { 0, 127, 74 }, { -24, 24, 0 }, { -100, 100, -7 },
	{ 1, 175, 160 }, { 0, 1, 0 }, { 1, 175, 32 }, { 0, 1, 1 }, { 0, 255, 255 }, { 1, 175, 48 }, { 0, 1, 1 },
	{ 0, 255, 255 }, { 1, 175, 175 }, { 0, 1, 0 },
	{ 0, 1, 0 }, { 0, 255, 255 }, { 0, 255, 255 }, { 1, 175, 64 }, { 0, 1, 1 }, { 0, 124, 64 },
	{ -127, 127, 64 }, { -127, 127, 64 }, { 0, 127, 24 }, { 0, 127, 0 },
	{ 0, 127, 48 }, { 0, 120, 96 }, { 20, 100, 100 }, { 0, 60, 20 }, { 0, 60, 10 },
	{ 0, 127, 64 }, { 0.05f, 8, 0.6f }, { 1, 400, 120 }, { 32, 1200, 320 }, { 0, 28, 0 }, { 0, 60, 0 },
	{ -64, 64, 0 }
};

int g_frame[2];

/** Register byte for a speed knob. Straight lines have 175 speeds, each 16 twice as fast as the last. A curved
 *  segment takes the exponential speed whose time constant is nearest a quarter of the straight one's length. */
int speed_byte(int speed, bool curved)
{
	if (!curved) return speed;
	const int row = speed >> 4, low = speed & 15;
	const double step = row ? double((16 + low) << (row - 1)) : low;
	const double wanted = std::log2(522240 / step / 4);
	static constexpr int EVERY[5] = { 0, 2, 4, 6, 7 }; // log2 of the frames between two steps, 0xb0 to 0xf0
	int best = 0xba;
	double least = 1e9;
	for (int r = 0; r < 5; r++)
		for (int l = 0; l <= 10; l++)
		{
			const double off = std::fabs(EVERY[r] + 10 - l - wanted);
			if (off < least) { least = off; best = 0xb0 + r * 16 + l; }
		}
	return best;
}

void write16(int channel, int reg, int value)
{
	PCM_Write(0x3e, uint8_t(channel));
	const int at = reg < 8 ? 0x10 + reg * 2 : 0x30 + (reg - 8) * 2;
	PCM_Write(at, uint8_t(value >> 8));
	PCM_Write(at + 1, uint8_t(value));
}

void write20(int channel, int reg, int value)
{
	static constexpr int AT[6] = { 0x0c, 0x2c, 0x08, 0x28, 0x04, 0x24 };
	PCM_Write(0x3e, uint8_t(channel));
	PCM_Write(AT[reg] + 1, uint8_t(value >> 16 & 15));
	PCM_Write(AT[reg] + 2, uint8_t(value >> 8));
	PCM_Write(AT[reg] + 3, uint8_t(value));
}

int two(int high, int low) { return (high & 255) << 8 | (low & 255); }

/** The mask ROMs have their address and data lines crossed on the board. */
void unscramble(const uint8_t *src, uint8_t *dst)
{
	static constexpr int AA[20] = { 2, 0, 3, 4, 1, 9, 13, 10, 18, 17, 6, 15, 11, 16, 8, 5, 12, 7, 14, 19 };
	static constexpr int DD[8] = { 2, 0, 4, 5, 7, 6, 3, 1 };
	for (uint32_t i = 0; i < ROM_SIZE; i++)
	{
		uint32_t a = i & ~0xfffffu;
		for (int j = 0; j < 20; j++) if (i >> j & 1) a |= 1u << AA[j];
		uint8_t d = 0;
		for (int j = 0; j < 8; j++) if (src[a] >> DD[j] & 1) d |= uint8_t(1 << j);
		dst[i] = d;
	}
}

} // namespace

void MCU_PostSample(int *sample) { g_frame[0] = sample[0]; g_frame[1] = sample[1]; }

class RolandGPSynth
{
public:
	RolandGPSynth()
	{
		for (int p = 0; p < P_COUNT; p++) m_param[p] = RANGE[p][2];
		PCM_Reset();
		// JV-880: 0xc0. Without bit 0x40 the chip gives each frame once instead of twice.
		PCM_Write(0x3c, 0x80);
		PCM_Write(0x3d, 0x20 | (VOICES - 1));
		write_reverb();
		write_chorus();
		write_mask();
	}

	void initialize(int sample_rate) { m_step = CHIP_RATE / std::max(8000, sample_rate); }

	/** ROM A, or A and B one after the other, as they come out of the instrument. */
	bool loadRom(uintptr_t data, int size)
	{
		if (!data || size < int(ROM_SIZE)) return false;
		const uint8_t *src = reinterpret_cast<const uint8_t *>(data);
		unscramble(src, waverom1);
		if (size >= int(2 * ROM_SIZE)) unscramble(src + ROM_SIZE, waverom2);
		m_loaded = true;
		return true;
	}

	void noteOn(int note, int velocity)
	{
		if (note < 0 || note > 127) return;
		if (velocity <= 0) { noteOff(note); return; }
		noteOff(note);
		if (!m_loaded) return;

		const int v = allocate();
		Voice &voice = m_voice[v];
		voice = Voice();
		voice.note = note;
		voice.stage = ATTACK;
		voice.age = ++m_age;
		voice.velocity = std::min(velocity, 127) / 127.0;
		voice.fresh = true;

		const int end = address(P_END_COARSE), start = std::min(address(P_START_COARSE), end), loop = std::min(address(P_LOOP_COARSE), end);
		const int from = start + m_offset <= end ? start + m_offset : start; // an offset past the end plays from the start
		m_offset = 0;
		const bool reverse = m_param[P_REVERSE] != 0;
		// Backwards the chip counts down, so the sound begins at its end. A sound that plays once has its loop on its end.
		write20(v, 4, reverse ? end - (from - start) : from);
		write20(v, 0, reverse ? (loop == end ? start : loop) : end);
		write20(v, 2, reverse ? (loop == end ? start : end) : loop);
		// Bit 5 clear with the voice switched on is a key on: the chip clears the voice in the next frame
		write16(v, 7, int(m_param[P_BANK]) << 8 | (reverse ? 0x80 : 0) | (m_param[P_LOOP_MODE] ? 0x40 : 0) | v);
		write_pitch(v);
		write_mix(v);
		write_filter_mode(v);
		write_segment(v, 255, P_ATTACK_SPEED);
		write16(v, 4, two(int(m_param[P_LEVEL2]), speed(P_LEVEL2_SPEED)));
		write16(v, 5, two(cutoff(P_CUTOFF_START), 0xba)); // 0xba: at the target in one step
		m_mask |= 1u << v;
		write_mask();
	}

	/** The level of the newest voice on this key, as if struck at this velocity, without a new attack. */
	void setNoteVolume(int note, int velocity)
	{
		const double next = std::clamp(velocity, 0, 127) / 127.0;
		for (int v = 0; v < VOICES; v++)
		{
			Voice &voice = m_voice[v];
			if (!held(v) || voice.note != note) continue;
			const bool attack = voice.stage == ATTACK;
			const double target = attack ? 255 : m_param[P_SUSTAIN_LEVEL];
			// The envelope's present level moves along, or the change would crawl at the segment's speed. From silence it is not known: take the target.
			const double level = voice.velocity > 0 ? pcm.ram2[v][9] * next / voice.velocity : target * 128 * next;
			pcm.ram2[v][9] = uint16_t(std::lround(std::min(level, 255 * 128 * next)));
			voice.velocity = next;
			write_segment(v, target, attack ? P_ATTACK_SPEED : P_DECAY_SPEED);
		}
	}

	void noteOff(int note)
	{
		for (int v = 0; v < VOICES; v++)
			if (held(v) && m_voice[v].note == note) release(v);
	}

	void allNotesOff()
	{
		for (int v = 0; v < VOICES; v++)
			if (held(v)) release(v);
	}

	void pitchBend(float semitones) { m_bend = std::isfinite(semitones) ? semitones : 0; write_all_pitches(); }

	/** Start position of the next note, in samples. */
	void setSampleOffset(int samples) { m_offset = std::clamp(samples, 0, 0xfffff); }

	void setParameter(int id, float value)
	{
		if (id < 0 || id >= P_COUNT || !std::isfinite(value)) return;
		value = std::clamp(value, RANGE[id][0], RANGE[id][1]);
		if (id != P_VOLUME && id != P_FINE_TUNE && id != P_CHORUS_RATE) value = std::round(value);
		if (m_param[id] == value) return;
		m_param[id] = value;

		switch (id)
		{
			case P_ROOT_KEY: case P_TRANSPOSE: case P_FINE_TUNE: write_all_pitches(); break;
			case P_VOLUME_LEFT: case P_VOLUME_RIGHT: case P_REVERB_SEND: case P_CHORUS_SEND:
				for (int v = 0; v < VOICES; v++) if (m_voice[v].stage != OFF) write_mix(v);
				break;
			case P_SUSTAIN_LEVEL:
				for (int v = 0; v < VOICES; v++) if (m_voice[v].stage == DECAY) write_segment(v, value, P_DECAY_SPEED);
				break;
			case P_LEVEL2:
				for (int v = 0; v < VOICES; v++) if (m_voice[v].stage != OFF) write16(v, 4, two(int(value), speed(P_LEVEL2_SPEED)));
				break;
			case P_FILTER_MODE: case P_RESONANCE: case P_CUTOFF:
				for (int v = 0; v < VOICES; v++)
				{
					if (m_voice[v].stage == OFF) continue;
					// The new resonance may not allow the cutoff the voice has, so both change together
					if (!m_voice[v].fresh) write_cutoff(v);
					write_filter_mode(v);
				}
				break;
			case P_REVERB_LEVEL: case P_REVERB_DECAY: case P_REVERB_SIZE: case P_REVERB_DAMPING: case P_REVERB_INPUT_DAMPING:
				write_reverb();
				break;
			case P_CHORUS_LEVEL: case P_CHORUS_RATE: case P_CHORUS_DEPTH: case P_CHORUS_DELAY: case P_CHORUS_FEEDBACK: case P_CHORUS_INPUT_DAMPING:
				write_chorus();
				break;
			case P_EFFECT_LINK: write_reverb(); write_chorus(); break;
			default: break; // read at the next key on or segment, or in process()
		}
	}

	void controlChange(int cc, int value)
	{
		if (cc == 7) setParameter(P_VOLUME, value / 127.0f);
		else if (cc == 120 || cc == 123) allNotesOff();
	}

	void programChange(int) {}

	void process(uintptr_t left, uintptr_t right, int frames)
	{
		float *l = reinterpret_cast<float *>(left), *r = reinterpret_cast<float *>(right);
		const float gain = float(m_param[P_VOLUME]) / 2147483648.0f;
		for (int i = 0; i < frames; i++)
		{
			while (m_phase >= 1) { next_frame(); m_phase -= 1; }
			l[i] = hermite(0) * gain;
			r[i] = hermite(1) * gain;
			m_phase += m_step;
		}
	}

	int activeVoices() const { return __builtin_popcount(m_mask); }

private:
	enum Stage { OFF, ATTACK, DECAY, RELEASE };
	struct Voice
	{
		int note = -1;
		Stage stage = OFF;
		bool fresh = false; // the key-on frame has not run yet
		uint32_t age = 0;
		double velocity = 0;
	};

	bool held(int v) const { return m_voice[v].stage == ATTACK || m_voice[v].stage == DECAY; }
	int address(int coarse) const { return int(m_param[coarse]) << 12 | int(m_param[coarse + 1]); }
	int speed(int id) const { return speed_byte(int(m_param[id]), m_param[id + 1] != 0); }
	int damping() const { return 127 - int(m_param[P_RESONANCE]); }

	/** The chip's filter runs away above k * k + 2 * k * q = 4 (k = cutoff / 128, q = damping / 64). */
	int cutoff(int id) const
	{
		const double q = damping() / 64.0;
		return std::min(int(m_param[id]), int(128 * (std::sqrt(q * q + 3.6) - q)));
	}

	/** A free voice, else the oldest released one, else the oldest. */
	int allocate() const
	{
		int best = 0;
		uint64_t best_rank = ~uint64_t(0);
		for (int v = 0; v < VOICES; v++)
		{
			const uint64_t rank = m_voice[v].stage == OFF ? 0 : (uint64_t(held(v) ? 2 : 1) << 32) + m_voice[v].age;
			if (rank < best_rank) { best_rank = rank; best = v; }
		}
		return best;
	}

	void write_mask()
	{
		for (int i = 0; i < 4; i++) PCM_Write(i, uint8_t(m_mask >> (24 - i * 8)));
		PCM_Read(0); // the chip takes the new mask over at the next read
	}

	void write_segment(int v, double target, int speed_id)
	{
		Voice &voice = m_voice[v];
		write16(v, 3, two(int(std::lround(target * voice.velocity)), speed(speed_id)));
	}

	void release(int v)
	{
		m_voice[v].stage = RELEASE;
		write_segment(v, 0, P_RELEASE_SPEED);
	}

	void write_pitch(int v)
	{
		const double semitones = m_voice[v].note + m_param[P_TRANSPOSE] - m_param[P_ROOT_KEY] + m_param[P_FINE_TUNE] / 100 + m_bend;
		write16(v, 0, int(std::clamp(std::lround(0x4000 * std::pow(2.0, semitones / 12)), 1L, 0xffffL)));
	}

	void write_all_pitches()
	{
		for (int v = 0; v < VOICES; v++)
			if (m_voice[v].stage != OFF) write_pitch(v);
	}

	void write_mix(int v)
	{
		write16(v, 1, two(int(m_param[P_VOLUME_LEFT]), int(m_param[P_VOLUME_RIGHT])));
		write16(v, 2, two(int(m_param[P_REVERB_SEND]), int(m_param[P_CHORUS_SEND])));
	}

	void write_filter_mode(int v) { write16(v, 6, damping() << 8 | (m_param[P_FILTER_MODE] ? 2 : 0)); }
	void write_cutoff(int v) { write16(v, 5, two(cutoff(P_CUTOFF), speed(P_CUTOFF_SPEED))); }

	void write_reverb()
	{
		// Four short all-pass lines, then two loops of all-pass, delay, all-pass, delay. In samples of 32000 Hz.
		static constexpr int LINES[12] = { 142, 107, 379, 277, 400, 2670, 1080, 2230, 545, 2530, 1590, 1900 };
		int at[13] = { 0 };
		for (int i = 0; i < 12; i++) at[i + 1] = at[i] + std::max(1, int(LINES[i] * m_param[P_REVERB_SIZE] / 100));
		const auto tap = [&](int line, double part) { return at[line] + int((at[line + 1] - at[line]) * part); };
		for (int i = 0; i < 6; i++) write16(28, i, at[i]);
		write16(28, 6, tap(5, 0.11)); write16(28, 7, tap(5, 0.67));
		write16(28, 8, at[6]); write16(28, 9, at[7]);
		write16(28, 10, tap(7, 0.53)); write16(28, 11, tap(7, 0.29));
		write16(29, 0, at[8]); write16(29, 1, at[9]);
		write16(29, 2, tap(9, 0.71)); write16(29, 3, tap(9, 0.13));
		write16(29, 4, at[10]); write16(29, 5, at[11]);
		write16(29, 6, tap(11, 0.23)); write16(29, 7, tap(11, 0.61));
		write16(29, 8, at[12]);

		const auto low_pass = [](int d) { return two(d, 64 - d); };
		const int damp = low_pass(int(m_param[P_REVERB_DAMPING]));
		const int level = int(m_param[P_REVERB_LEVEL]), link = std::max(0, int(m_param[P_EFFECT_LINK]));
		write16(30, 0, two(int(m_param[P_REVERB_DECAY]), 0xa0));
		write16(30, 1, low_pass(int(m_param[P_REVERB_INPUT_DAMPING])));
		write16(30, 2, two(level, link));
		write16(30, 3, two(level, link));
		write16(30, 4, two(64, 32));
		write16(30, 5, two(0, 32));
		write16(30, 6, two(32, -32));
		write16(30, 7, damp);
		write16(30, 8, damp);
	}

	void write_chorus()
	{
		const int level = int(m_param[P_CHORUS_LEVEL]), feedback = int(m_param[P_CHORUS_FEEDBACK]);
		const int link = std::max(0, -int(m_param[P_EFFECT_LINK]));
		const int depth = int(m_param[P_CHORUS_DEPTH]), first = CHORUS_AT + int(m_param[P_CHORUS_DELAY]);
		const int damp = int(m_param[P_CHORUS_INPUT_DAMPING]);
		write16(29, 9, CHORUS_AT);
		// The read point goes up and down between "loop" and "end", so each has to stay between them
		if (depth != m_depth || first != m_first)
		{
			m_depth = depth;
			m_first = first;
			write20(31, 0, first + depth);
			write20(31, 2, first);
			write20(31, 4, first);
			write16(31, 8, 0);
		}
		write16(31, 0, std::clamp(int(std::lround(m_param[P_CHORUS_RATE] * 2 * depth / CHIP_RATE * 0x4000)), 1, 0x3fff));
		write16(31, 7, 0x40 | 0x20 | 31);
		write16(31, 1, two(damp, 64 - damp));
		write16(31, 2, two(level, link / 2));
		write16(31, 3, two(0, feedback));
		write16(31, 4, two(0, link / 2));
		write16(31, 5, two(level, feedback));
	}

	void next_frame()
	{
		PCM_Update(pcm.cycles + 1);
		bool stopped = false;
		for (int v = 0; v < VOICES; v++)
		{
			Voice &voice = m_voice[v];
			if (voice.stage == OFF) continue;
			if (voice.fresh)
			{
				// The chip sets bit 5 in the key-on frame. Its very first frame starts no voice.
				if (pcm.ram2[v][7] & 0x20) { voice.fresh = false; write_cutoff(v); }
				continue;
			}
			const int level = pcm.ram2[v][9];
			if (voice.stage == ATTACK)
			{
				// A curved segment stops short of its target by less than one step of its shift
				const int byte = pcm.ram2[v][3] & 255;
				const int short_by = byte >= 0xb0 ? (1 << ((10 - byte) & 15)) - 1 : 0;
				if (level + short_by >= (pcm.ram2[v][3] >> 8) << 7)
				{
					voice.stage = DECAY;
					write_segment(v, m_param[P_SUSTAIN_LEVEL], P_DECAY_SPEED);
				}
			}
			else if (voice.stage == RELEASE && level < 32) // -60 dB
			{
				voice = Voice();
				m_mask &= ~(1u << v);
				stopped = true;
			}
		}
		if (stopped) write_mask();
		for (int c = 0; c < 2; c++)
		{
			for (int i = 0; i < 3; i++) m_history[c][i] = m_history[c][i + 1];
			m_history[c][3] = float(g_frame[c]);
		}
	}

	float hermite(int c) const
	{
		const float *h = m_history[c], t = float(m_phase);
		const float a = 0.5f * (h[3] - h[0]) + 1.5f * (h[1] - h[2]);
		const float b = h[0] - 2.5f * h[1] + 2 * h[2] - 0.5f * h[3];
		return ((a * t + b) * t + 0.5f * (h[2] - h[0])) * t + h[1];
	}

	std::array<Voice, VOICES> m_voice;
	double m_param[P_COUNT] = {};
	double m_bend = 0, m_phase = 0, m_step = 1;
	uint32_t m_age = 0, m_mask = 0;
	int m_offset = 0, m_depth = -1, m_first = -1;
	bool m_loaded = false;
	float m_history[2][4] = {};
};

EMSCRIPTEN_BINDINGS(RolandGPSynth) {
	emscripten::class_<RolandGPSynth>("RolandGPSynth")
		.constructor<>()
		.function("initialize", &RolandGPSynth::initialize)
		.function("loadRom", &RolandGPSynth::loadRom)
		.function("noteOn", &RolandGPSynth::noteOn)
		.function("noteOff", &RolandGPSynth::noteOff)
		.function("setNoteVolume", &RolandGPSynth::setNoteVolume)
		.function("allNotesOff", &RolandGPSynth::allNotesOff)
		.function("setParameter", &RolandGPSynth::setParameter)
		.function("controlChange", &RolandGPSynth::controlChange)
		.function("pitchBend", &RolandGPSynth::pitchBend)
		.function("programChange", &RolandGPSynth::programChange)
		.function("setSampleOffset", &RolandGPSynth::setSampleOffset)
		.function("activeVoices", &RolandGPSynth::activeVoices)
		.function("process", &RolandGPSynth::process);
}
