// What the drum machines with rendered hits share: the strikes they report, the gain of a LEVEL knob, the fade of POWER and the
// song as DIN sync master.
#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <vector>

class Strikes {
public:
	void add(int offset, uint32_t voices, int velocity = 0)
	{
		if (voices != 0 && m_list.size() < 64)
			m_list.push_back(uint32_t(velocity) << 24 | uint32_t(offset) << 16 | voices);
	}
	int take(uint32_t *out, int capacity)
	{
		const int n = std::min(int(m_list.size()), capacity);
		std::copy_n(m_list.begin(), n, out);
		m_list.clear();
		return n;
	}
	void clear() { m_list.clear(); }

private:
	std::vector<uint32_t> m_list;
};

// A curve measured at 0, 1 .. 10 of a LEVEL knob
inline float levelGain(const float (&curve)[11], float position)
{
	const float x = std::clamp(position, 0.0f, 10.0f);
	const int i = std::min(9, int(x));
	return curve[i] + (curve[i + 1] - curve[i]) * (x - float(i));
}

// POWER: 5 ms to silence and back (upstream PluginProcessor.cpp processBlock), and the mute after switching on
class PowerFade {
public:
	void prepare(double rate, double muteSeconds = 0)
	{
		m_step = float(1 / (0.005 * rate));
		m_mute = int(muteSeconds * rate);
		m_gain = 1;
		m_left = 0;
	}
	void switchedOn() { m_left = m_mute; }
	// Skips the mute: a circuit that runs has its own
	void apply(bool on, float *x, int n, bool muted = true)
	{
		if (on && m_gain >= 1 && m_left == 0)
			return;
		for (int i = 0; i < n; ++i) {
			const bool open = on && !(muted && m_left > 0);
			m_left = std::max(0, m_left - 1);
			m_gain = open ? std::min(1.0f, m_gain + m_step) : std::max(0.0f, m_gain - m_step);
			x[i] *= m_gain;
		}
	}

private:
	float m_step = 0, m_gain = 1;
	int m_mute = 0, m_left = 0;
};

// The song as DIN sync master, one call per sample: RUN, then the clocks of the 16th the song is in, each high and low long
// enough for a firmware that polls (upstream PluginProcessor.cpp processBlock).
class SongSync {
public:
	void prepare(double rate, double gapSeconds)
	{
		m_rate = rate;
		m_gap = int(std::ceil(gapSeconds * rate));
		stop();
	}
	void song(float bpm, bool playing)
	{
		if (std::isfinite(bpm) && bpm > 0)
			m_bpm = bpm;
		if (playing && !m_playing)
			m_beat = 0;
		m_playing = playing;
	}
	bool playing() const { return m_playing; }
	float bpm() const { return float(m_bpm); }
	void stop()
	{
		m_clocks = m_line = false;
		m_sinceRun = 0;
		m_lineFor = kLong;
	}
	bool tick()
	{
		const double phase = m_beat * 24;
		const auto now = int64_t(std::floor(phase));
		const bool high = phase - std::floor(phase) < 0.5;
		if (!m_clocks) {
			const int64_t first = int64_t(std::floor(m_beat * 4)) * 6;
			if (m_sinceRun >= m_gap && now - first < 5) {
				m_clocks = true;
				m_next = first;
			}
			++m_sinceRun;
		}
		if (m_clocks) {
			m_lineFor = std::min(m_lineFor + 1, kLong);
			if (!m_line && m_next <= now && m_lineFor >= m_gap) {
				m_line = true;
				m_lineFor = 0;
				++m_next;
			} else if (m_line && m_lineFor >= m_gap && (!high || now != m_next - 1)) {
				m_line = false;
				m_lineFor = 0;
			}
		}
		m_beat += m_bpm / 60 / m_rate;
		return m_clocks && m_line;
	}

private:
	static constexpr int kLong = 1 << 20;
	double m_rate = 48000, m_beat = 0, m_bpm = 125;
	int m_gap = 0, m_sinceRun = 0, m_lineFor = kLong;
	int64_t m_next = 0;
	bool m_playing = false, m_clocks = false, m_line = false;
};
