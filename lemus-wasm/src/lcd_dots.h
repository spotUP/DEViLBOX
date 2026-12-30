// A character display for lemus_levels: 1 while it is on, then two numbers a character (rows 0-3, rows 4-7), five bits a row, the
// top one highest. The dots, not the codes: the characters come from the user's ROM, which only the worklet has.
#pragma once

#include <algorithm>
#include <cstdint>

template <int kLines, int kColumns> struct LcdDots {
	static constexpr int kLevels = 1 + 2 * kLines * kColumns;

	// row(line, column, y): the five dots of a row, bit 4 the left one
	template <typename Row> static int write(float *out, int capacity, bool on, Row row)
	{
		if (capacity < kLevels)
			return 0;
		std::fill_n(out, kLevels, 0.0f);
		if (!on)
			return kLevels;
		*out++ = 1;
		for (int line = 0; line < kLines; ++line)
			for (int column = 0; column < kColumns; ++column)
				for (int half = 0; half < 2; ++half) {
					uint32_t dots = 0;
					for (int y = 0; y < 4; ++y)
						dots = dots << 5 | (row(line, column, 4 * half + y) & 0x1f);
					*out++ = float(dots);
				}
		return kLevels;
	}
};
