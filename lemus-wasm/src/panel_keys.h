// The buttons of a panel that a firmware scans. A press shorter than the scan (a click, two parameter changes in one block)
// would not be seen, so every change of a button stays for kHoldSeconds before the next one, and a short press is kept.
#pragma once

#include <array>

template <int N> class PanelKeys {
public:
	static constexpr double kHoldSeconds = 0.02;

	void prepare(double rate) { m_holdSamples = int(kHoldSeconds * rate); }
	void set(int key, bool down)
	{
		m_pressed[key] = m_pressed[key] || (down && !m_want[key]);
		m_want[key] = down;
	}
	void clear()
	{
		m_want.fill(false);
		m_pressed.fill(false);
	}
	// `samples` went by; apply(key, down) for every button that changes now.
	template <typename Apply> void advance(int samples, Apply apply)
	{
		for (int k = 0; k < N; ++k) {
			if ((m_left[k] -= samples) > 0)
				continue;
			m_left[k] = 0;
			const bool now = m_pressed[k] || m_want[k];
			m_pressed[k] = false;
			if (now == m_live[k])
				continue;
			m_live[k] = now;
			m_left[k] = m_holdSamples;
			apply(k, now);
		}
	}

private:
	std::array<bool, N> m_want{}, m_pressed{}, m_live{};
	std::array<int, N> m_left{};
	int m_holdSamples = 960;
};
