/*
 * MenusInEditor.h — opens every JUCE menu inside the editor, shared by the plug-in view bridges.
 *
 * A menu without a parent component opens as a second window. The page draws the editor only and sends the mouse to its
 * window only, so such a menu was never seen and nothing in it could be picked. Every menu, those of a ComboBox too, asks
 * the look and feel for its parent, and only LookAndFeel_V2 answers: the linker sends that question here.
 *
 * Include it once, in the bridge, link with
 *   -Wl,--wrap=_ZThn32_N4juce14LookAndFeel_V232getParentComponentForMenuOptionsERKNS_9PopupMenu7OptionsE
 * and hand in the mouse with sendMouse(). The name is that of the call through PopupMenu::LookAndFeelMethods; when a new
 * JUCE changes it the flag does nothing, and the menu tests of pluginViewsTakeAndDrawValues.test.ts fail.
 */
#pragma once

#include <juce_gui_basics/juce_gui_basics.h>

static juce::Component::SafePointer<juce::Component> g_menuEditor;

extern "C" juce::Component* __wrap__ZThn32_N4juce14LookAndFeel_V232getParentComponentForMenuOptionsERKNS_9PopupMenu7OptionsE(
    void*, const juce::PopupMenu::Options& options)
{
    auto* editor = g_menuEditor.getComponent();
    return editor ? editor : options.getParentComponent();
}

// x and y are pixels of the picture, which shows the editor at this scale.
static void sendMouse(juce::Component* editor, int x, int y, float scale, juce::ModifierKeys mods)
{
    auto* peer = editor ? editor->getPeer() : nullptr;
    if (!peer) return;
    g_menuEditor = editor;
    juce::ModifierKeys::currentModifiers = mods; // as a native window does; a menu picks nothing without it
    const auto pos = juce::Point<float>((float)x / scale, (float)y / scale);
    juce::Desktop::setMousePosition(editor->localPointToGlobal(pos).roundToInt()); // some menus open at the pointer
    peer->handleMouseEvent(juce::MouseInputSource::InputSourceType::mouse, pos, mods, 0.0f, 0.0f,
                           (juce::int64)juce::Time::currentTimeMillis());
}
