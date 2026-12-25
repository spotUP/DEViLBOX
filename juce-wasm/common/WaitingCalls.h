/*
 * WaitingCalls.h — answers for JUCE calls that wait for the user, shared by the plug-in view bridges.
 *
 * A plug-in opens menus, questions and file windows with calls that wait for the answer. The page has one thread, so
 * such a call never returned and froze the page. The linker sends those calls to a __wrap_ function (--wrap in the
 * CMakeLists.txt of the view): the first call asks the user and answers "cancelled"; when the user has picked, the
 * click that asked is sent again and the call gets the picked answer.
 *
 * Include it once, in the bridge, after `static juce::AudioProcessorEditor* g_editor`. The bridge sends mouse buttons
 * with sendButton() and moves with sendMouse(), and its tick calls sendClickAgain() while g_sendAgain is set.
 */
#pragma once

#include <vector>
#include <juce_gui_basics/juce_gui_basics.h>

static juce::LookAndFeel* g_menuLook = nullptr; // for the menus shown here; none: the JUCE look

struct Click { juce::Point<float> pos; juce::ModifierKeys mods; };
static Click g_lastDown, g_lastUp;
static Click g_down, g_up;             // the click that asked
static bool g_inClick = false;
static bool g_askedOnDown = false;     // its release is still to come
static bool g_questionOpen = false;
static bool g_sendAgain = false;       // the next tick repeats the click
static std::vector<int> g_answers;     // of this click, in the order they are asked (a menu, then "are you sure")
static size_t g_nextAnswer = 0;

static void answered(int answer)
{
    g_questionOpen = false;
    if (!g_editor) return;
    if (answer == 0) { g_answers.clear(); return; }
    g_answers.push_back(answer);
    g_sendAgain = true;
}

/** True when the answer is known, or when nothing may be shown (answer 0). False: show the question. */
static bool answerKnown(int& answer)
{
    answer = 0;
    if (g_nextAnswer < g_answers.size()) { answer = g_answers[g_nextAnswer++]; return true; }
    return !g_editor || !g_inClick || g_questionOpen;
}

static void questionShown()
{
    g_questionOpen = true;
    g_down = g_lastDown;
    g_up = g_lastUp;
    g_askedOnDown = juce::ModifierKeys::currentModifiers.isAnyMouseButtonDown();
}

static void sendMouse(const Click& click)
{
    if (!g_editor) return;
    juce::ModifierKeys::currentModifiers = click.mods; // as a native window does; a menu picks nothing without it
    if (auto* peer = g_editor->getPeer())
        peer->handleMouseEvent(juce::MouseInputSource::InputSourceType::mouse, click.pos, click.mods,
                               0.0f, 0.0f, (juce::int64)juce::Time::currentTimeMillis());
}

static void sendButton(const Click& click)
{
    if (click.mods.isAnyMouseButtonDown()) g_lastDown = click;
    else
    {
        g_lastUp = click;
        if (g_askedOnDown) g_up = click;
        g_askedOnDown = false;
    }
    const juce::ScopedValueSetter<bool> inClick(g_inClick, true);
    sendMouse(click);
}

static void sendClickAgain()
{
    g_sendAgain = false;
    g_nextAnswer = 0;
    const Click down = g_down, up = g_up;
    sendButton(down);
    sendButton(up);
    if (!g_questionOpen) g_answers.clear();
}

static void showBox(const juce::String& title, const juce::String& message, const juce::StringArray& buttons, bool ask)
{
    auto* box = new juce::AlertWindow(title, message, juce::MessageBoxIconType::NoIcon);
    for (int i = 0; i < buttons.size(); i++) box->addButton(buttons[i], i == 0 ? 1 : 0);
    g_editor->addAndMakeVisible(box);
    box->setCentrePosition(g_editor->getLocalBounds().getCentre());
    questionShown();
    box->enterModalState(true, juce::ModalCallbackFunction::create([ask](int answer) { answered(ask ? answer : 0); }), true);
}

extern "C" {

int __wrap__ZN4juce9PopupMenu4showEiiiiPNS_21ModalComponentManager8CallbackE(
    juce::PopupMenu* menu, int, int, int, int, juce::ModalComponentManager::Callback*)
{
    int answer;
    if (answerKnown(answer) || menu->getNumItems() == 0) return answer;
    juce::PopupMenu shown(*menu);
    shown.setLookAndFeel(g_menuLook);
    questionShown();
    const auto at = g_editor->localPointToGlobal(g_down.pos.toInt());
    shown.showMenuAsync(juce::PopupMenu::Options().withParentComponent(g_editor)
                            .withTargetScreenArea(juce::Rectangle<int>(at.x, at.y, 1, 1)),
                        answered);
    return 0;
}

bool __wrap__ZN4juce11AlertWindow15showOkCancelBoxENS_18MessageBoxIconTypeERKNS_6StringES4_S4_S4_PNS_9ComponentEPNS_21ModalComponentManager8CallbackE(
    juce::MessageBoxIconType, const juce::String& title, const juce::String& message, const juce::String& yes,
    const juce::String& no, juce::Component*, juce::ModalComponentManager::Callback*)
{
    int answer;
    if (!answerKnown(answer)) showBox(title, message, { yes.isEmpty() ? "OK" : yes, no.isEmpty() ? "Cancel" : no }, true);
    return answer != 0;
}

void __wrap__ZN4juce11AlertWindow14showMessageBoxENS_18MessageBoxIconTypeERKNS_6StringES4_S4_PNS_9ComponentE(
    juce::MessageBoxIconType, const juce::String& title, const juce::String& message, const juce::String& button, juce::Component*)
{
    if (g_editor && !g_questionOpen) showBox(title, message, { button.isEmpty() ? "OK" : button }, false);
}

} // extern "C"
