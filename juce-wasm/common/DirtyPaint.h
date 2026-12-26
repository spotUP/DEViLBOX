/*
 * DirtyPaint.h — draws only what JUCE asked to draw again, shared by the plug-in view bridges.
 *
 * Include it once, in the bridge. init calls keepDirtyArea() once the editor exists, every input the page hands in
 * calls inputCame(), and tick returns paintDirty().
 */
#pragma once

#include <juce_gui_basics/juce_gui_basics.h>

// What JUCE asked to draw again since the last frame, in editor coordinates. The window of this build ignores such
// requests; the image cache of the editor is asked first and keeps them here. It holds no picture.
static juce::RectangleList<int> g_dirty;
class DirtyArea : public juce::CachedComponentImage
{
public:
    explicit DirtyArea(juce::Component& c) : owner(c) {}
    void paint(juce::Graphics& g) override { owner.paintEntireComponent(g, true); }
    bool invalidateAll() override { return invalidate(owner.getLocalBounds()); }
    bool invalidate(const juce::Rectangle<int>& area) override { g_dirty.add(area); return false; }
    void releaseResources() override {}
private:
    juce::Component& owner;
};

// Some editors read a part of what they draw only while painting and ask for no repaint when that changes: a slider
// that another control switches off, a hover that ended under a menu. So the whole editor is drawn once more when an
// input has come to rest; never during a drag.
static constexpr int RESTING_FRAMES = 8;
static int g_framesToWholePaint = 0;
static void inputCame() { g_framesToWholePaint = RESTING_FRAMES; }

static void keepDirtyArea(juce::Component& editor)
{
    editor.setCachedComponentImage(new DirtyArea(editor)); // the editor owns it
    g_dirty = editor.getLocalBounds();
}

// Returns the box of the picture that was drawn again as four ints (x, y, width, height), null when nothing changed.
static const int* paintDirty(juce::Component& editor, juce::Image& picture, float scale)
{
    if (g_framesToWholePaint > 0 && --g_framesToWholePaint == 0) g_dirty = editor.getLocalBounds();

    juce::RectangleList<int> area;
    for (const auto& dirty : g_dirty)
        area.add((dirty.toFloat() * scale).getSmallestIntegerContainer());
    g_dirty.clear(); // before painting: what a paint asks for belongs to the next frame
    if (!area.clipTo(picture.getBounds())) return nullptr;

    juce::Graphics g(picture);
    g.reduceClipRegion(area);
    g.fillAll(juce::Colours::black);
    if (scale != 1.0f)
        g.addTransform(juce::AffineTransform::scale(scale));
    editor.paintEntireComponent(g, true);

    static int box[4];
    const auto bounds = area.getBounds();
    box[0] = bounds.getX(); box[1] = bounds.getY(); box[2] = bounds.getWidth(); box[3] = bounds.getHeight();
    return box;
}
