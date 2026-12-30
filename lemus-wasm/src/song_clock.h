// The song as MIDI clock (24 a quarter note) for a unit that follows MIDI sync: Start on a bar line, the clocks, Stop, and two
// clocks after it, which some firmware needs before its sequencer stops. The times are upstream's for the TR-707
// (machines/tr707/plugin/PluginProcessor.h, measured on the firmware): a Start counts for the next clock only when it comes well
// before it. The song tells no position beyond "it plays from its start", so a unit that joins later starts at the next bar of 4.
#pragma once

#include <cmath>
#include <cstdint>

class SongClock {
public:
	static constexpr double kLeadSeconds = 0.005;

	void prepare(double rate)
	{
		m_rate = rate;
		m_started = false;
		m_tail = 0;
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
	bool started() const { return m_started; }
	float bpm() const { return float(m_bpm); }

	// One sample. ready: the unit follows MIDI clock now. send(byte)
	template <typename Send> void tick(bool ready, Send send)
	{
		const double lead = kLeadSeconds * m_rate, perSample = m_bpm / 60 / m_rate * 24; // clocks a sample
		if (!ready || !m_playing) {
			if (m_started) {
				send(uint8_t(0xfc));
				m_started = false;
				m_tail = 2;
				m_tailIn = 1 / perSample;
			}
			if (m_tail > 0 && ready && (m_tailIn -= 1) <= 0) {
				send(uint8_t(0xf8));
				--m_tail;
				m_tailIn += 1 / perSample;
			}
		} else {
			m_tail = 0;
			if (!m_started) {
				const double bar = std::ceil(m_beat / 4 - 0.05); // up to a bar line just gone
				if ((bar * 4 - m_beat) * 24 / perSample < 1) {
					send(uint8_t(0xfa));
					m_started = true;
					m_next = int64_t(bar) * 96;
				}
			}
			// Every clock a lead behind its place, so the first one follows the Start by it
			else if ((double(m_next) - m_beat * 24) / perSample + lead <= 0) {
				send(uint8_t(0xf8));
				++m_next;
			}
		}
		if (m_playing)
			m_beat += perSample / 24;
	}

private:
	double m_rate = 48000, m_bpm = 125, m_beat = 0, m_tailIn = 0;
	int64_t m_next = 0;
	int m_tail = 0;
	bool m_playing = false, m_started = false;
};
