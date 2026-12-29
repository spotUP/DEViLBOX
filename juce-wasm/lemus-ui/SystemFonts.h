/*
 * SystemFonts.h — the faces a view asks the computer for by name. A browser has none, and upstream's SH-101 and TB-303
 * draw their legends in "Helvetica Neue" and "Times New Roman" (their other machines carry their fonts). Here those names
 * give Nimbus Sans and Nimbus Roman of the URW base 35 fonts, the same designs with the same widths, which upstream itself
 * takes for the Helvetica legends of the RAT and the BBE 362. The view's source stays as it is: JUCE asks the look-and-feel
 * for the typeface of every font (LookAndFeel::getTypefaceForFont).
 */
#pragma once

#include <juce_gui_basics/juce_gui_basics.h>

class LemusSystemFonts : public juce::LookAndFeel_V4
{
public:
    // The face for `family` with these styles. Data: an embedded .ttf.
    void add(const char* family, bool bold, bool italic, const char* data, int size)
    {
        m_faces.push_back({family, bold, italic, juce::Typeface::createSystemTypefaceFor(data, size_t(size))});
    }
    void install() { juce::LookAndFeel::setDefaultLookAndFeel(this); }
    ~LemusSystemFonts() override
    {
        if (&juce::LookAndFeel::getDefaultLookAndFeel() == this) juce::LookAndFeel::setDefaultLookAndFeel(nullptr);
    }

    juce::Typeface::Ptr getTypefaceForFont(const juce::Font& font) override
    {
        const auto family = font.getTypefaceName();
        const Face* sameFamily = nullptr;
        for (const auto& f : m_faces)
        {
            if (family != f.family) continue;
            if (f.bold == font.isBold() && f.italic == font.isItalic()) return f.face;
            // A weight or slant that is not here ("Medium"): the family's upright face of the nearest weight
            if (sameFamily == nullptr || (f.bold == font.isBold() && !f.italic)) sameFamily = &f;
        }
        return sameFamily != nullptr ? sameFamily->face : LookAndFeel_V4::getTypefaceForFont(font);
    }

private:
    struct Face
    {
        juce::String family;
        bool bold, italic;
        juce::Typeface::Ptr face;
    };
    std::vector<Face> m_faces;
};
