/*
 * LemusLcd.h — a character display whose characters come from the user's ROM, which only the worklet has. It sends the dots of
 * every place (lemus-wasm/src/lcd_dots.h), so here each place has a character of its own, and the dots go into its row of the
 * character table that upstream's view draws from (16 bytes a character, rows 0-7).
 */
#pragma once

#include <juce_core/juce_core.h>
#include <array>
#include <vector>

template <int kLines, int kColumns>
class LemusLcd
{
public:
    static constexpr int kChars = kLines * kColumns, kLevels = 1 + 2 * kChars;

    LemusLcd() : m_font(4096)
    {
        for (int i = 0; i < kChars; ++i) text[i / kColumns][i % kColumns] = uint8_t(kFirst + i);
    }
    // One value of LcdDots::write
    void setLevel(int index, float value)
    {
        if (index == 0) on = value >= 0.5f;
        if (index < 1 || index >= kLevels) return;
        const int place = (index - 1) / 2, half = (index - 1) % 2;
        const auto dots = uint32_t(juce::jmax(0, juce::roundToInt(value)));
        uint8_t* rows = m_font.data() + (kFirst + place) * 16 + 4 * half;
        for (int row = 0; row < 4; ++row)
        {
            const auto now = uint8_t(dots >> (5 * (3 - row)) & 0x1f);
            m_moved[size_t(place)] = m_moved[size_t(place)] || rows[row] != now;
            rows[row] = now;
        }
    }
    // Before the view looks. It draws the display again when a code changes, so a place whose dots changed takes its other code;
    // both have its dots.
    void show()
    {
        for (int place = 0; place < kChars; ++place)
        {
            if (!m_moved[size_t(place)]) continue;
            m_moved[size_t(place)] = false;
            const uint8_t* rows = m_font.data() + (kFirst + place) * 16;
            std::copy_n(rows, 16, m_font.data() + (kFirst + kChars + place) * 16);
            uint8_t& code = text[place / kColumns][place % kColumns];
            code = uint8_t(code < kFirst + kChars ? code + kChars : code - kChars);
        }
    }
    const std::vector<uint8_t>& font() const { return m_font; }

    bool on = false;
    uint8_t text[kLines][kColumns]{};

private:
    static constexpr int kFirst = 16; // a view draws lower codes from the unit's own eight characters
    static_assert(kFirst + 2 * kChars <= 256);
    std::vector<uint8_t> m_font;
    std::array<bool, size_t(kChars)> m_moved{};
};
