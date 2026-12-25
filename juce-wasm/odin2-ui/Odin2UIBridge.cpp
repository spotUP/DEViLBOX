/*
 * Odin2UIBridge.cpp — WASM framebuffer bridge for Odin2 UI
 * Follows the proven OBXf/Dexed UI bridge pattern.
 */

#include <emscripten.h>
#include <emscripten/bind.h>

#include <juce_core/juce_core.h>
#include <juce_audio_basics/juce_audio_basics.h>
#include <juce_data_structures/juce_data_structures.h>
#include <juce_events/juce_events.h>
#include <juce_graphics/juce_graphics.h>
#include <juce_gui_basics/juce_gui_basics.h>
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_audio_utils/juce_audio_utils.h>

// m_value_tree is private in the plug-in; the engine wrapper (odin2/Odin2WASM.cpp) opens it the same way.
#define private public
#include "PluginProcessor.h"
#undef private
#include "PluginEditor.h"

// Odin2 base: 200×154, default scale 6 = 150% → 1200×924
// We use scale 4 (100%) = 800×616 for a reasonable WASM framebuffer
constexpr int FB_WIDTH  = 1200;
constexpr int FB_HEIGHT = 924;

static float g_scale = 1.0f;
static OdinAudioProcessor* g_processor = nullptr;
static bool g_fromHost = false;         // a value the page hands in is not reported back
static bool g_selectorsChanged = false; // the next tick redraws the plates
static juce::AudioProcessorEditor* g_editor = nullptr;
static juce::Image* g_framebuffer = nullptr;
static int g_fbWidth  = FB_WIDTH;
static int g_fbHeight = FB_HEIGHT;

// Defined in libjuce-wasm.a (juce_Messaging_wasm.cpp)
extern "C" void juce_wasm_dispatch_messages();

// ── ParamForwarder: catches JUCE param changes and sends to JS ──
class ParamForwarder : public juce::AudioProcessorParameter::Listener
{
public:
    void parameterValueChanged(int parameterIndex, float newValue) override
    {
        if (g_fromHost) return;
        EM_ASM({
            if (typeof window !== 'undefined' && window._odin2UIParamCallback)
                window._odin2UIParamCallback($0, $1);
        }, parameterIndex, (double)newValue);
    }

    void parameterGestureChanged(int, bool) override {}
};

static ParamForwarder* g_paramForwarder = nullptr;

// ── Selectors: numeric ValueTree properties (oscillator and filter types, waves, modulation routing) ──
static const char* const SELECTOR_TREES[] = { "osc", "misc", "lfo", "fx", "mod" };

static bool isSelector(const juce::ValueTree& tree, const juce::Identifier& property)
{
    const juce::var& value = tree[property];
    if (!(value.isInt() || value.isInt64() || value.isDouble() || value.isBool())) return false;
    for (auto* name : SELECTOR_TREES)
        if (tree.hasType(juce::Identifier(name))) return true;
    return false;
}

class SelectorForwarder : public juce::ValueTree::Listener
{
public:
    void valueTreePropertyChanged(juce::ValueTree& tree, const juce::Identifier& property) override
    {
        if (g_fromHost || !isSelector(tree, property)) return;
        EM_ASM({
            if (typeof window !== 'undefined' && window._odin2UISelectorCallback)
                window._odin2UISelectorCallback(UTF8ToString($0), UTF8ToString($1), $2);
        }, tree.getType().toString().toRawUTF8(), property.toString().toRawUTF8(), (double)tree[property]);
    }
};

static SelectorForwarder* g_selectorForwarder = nullptr;

// ── Menus and questions ──
// Odin2 opens its menus and alert boxes with calls that wait for the answer. The page has one thread, so such a call
// never returned and froze the page. The linker sends those calls here (--wrap in CMakeLists.txt): the first call shows
// the question inside the editor and answers "cancelled"; when the user has picked, the click that asked is sent again
// and the call gets the picked answer.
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
    static OdinMenuFeels look; // the menu's own look may live on the stack of the caller
    juce::PopupMenu shown(*menu);
    shown.setLookAndFeel(&look);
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

// ── Exported C functions ──────────────────────────────────────────────────────

extern "C" {

static void odin2_ui_init_common(float scale)
{
    if (scale < 1.0f) scale = 1.0f;
    if (scale > 4.0f) scale = 4.0f;
    g_scale = scale;

    juce::MessageManager::getInstance();

    g_processor = new OdinAudioProcessor();

    // Attach parameter forwarder to all params
    g_paramForwarder = new ParamForwarder();
    auto& params = g_processor->getParameters();
    for (auto* p : params)
        p->addListener(g_paramForwarder);

    // Emit parameter ID array to JS
    EM_ASM({ window._odin2ParamIds = []; });
    for (int i = 0; i < params.size(); i++)
    {
        if (auto* pwid = dynamic_cast<juce::AudioProcessorParameterWithID*>(params[i]))
        {
            EM_ASM({ window._odin2ParamIds.push(UTF8ToString($0)); },
                   pwid->paramID.toRawUTF8());
        }
        else
        {
            EM_ASM({ window._odin2ParamIds.push(""); });
        }
    }

    // Emit the start value of every selector to JS
    EM_ASM({ window._odin2UISelectors = {}; });
    for (auto* name : SELECTOR_TREES)
    {
        const auto tree = g_processor->m_value_tree.state.getChildWithName(juce::Identifier(name));
        for (int i = 0; i < tree.getNumProperties(); i++)
        {
            const auto property = tree.getPropertyName(i);
            if (isSelector(tree, property))
                EM_ASM({ window._odin2UISelectors[UTF8ToString($0) + "." + UTF8ToString($1)] = $2; },
                       name, property.toString().toRawUTF8(), (double)tree[property]);
        }
    }
    g_selectorForwarder = new SelectorForwarder();
    g_processor->m_value_tree.state.addListener(g_selectorForwarder);

    g_editor = g_processor->createEditor();
    juce_wasm_dispatch_messages();

    if (g_editor)
    {
        int nativeW = g_editor->getWidth();
        int nativeH = g_editor->getHeight();
        if (nativeW <= 0) nativeW = FB_WIDTH;
        if (nativeH <= 0) nativeH = FB_HEIGHT;

        g_editor->addToDesktop(0);
        g_editor->setVisible(true);
        juce_wasm_dispatch_messages();

        g_fbWidth  = (int)(nativeW * g_scale);
        g_fbHeight = (int)(nativeH * g_scale);
    }

    g_framebuffer = new juce::Image(juce::Image::ARGB, g_fbWidth, g_fbHeight, true);
    EM_ASM({ console.log("[Odin2UI WASM] Init complete: " + $0 + "x" + $1 + " (scale=" + $2 + ")"); },
           g_fbWidth, g_fbHeight, (double)g_scale);
}

EMSCRIPTEN_KEEPALIVE
void odin2_ui_init()
{
    odin2_ui_init_common(1.0f);
}

EMSCRIPTEN_KEEPALIVE
void odin2_ui_init_scaled(float scale)
{
    odin2_ui_init_common(scale);
}

EMSCRIPTEN_KEEPALIVE
void odin2_ui_tick()
{
    if (!g_editor || !g_framebuffer) return;

    juce_wasm_dispatch_messages();
    if (g_sendAgain) sendClickAgain();

    if (g_selectorsChanged)
    {
        g_selectorsChanged = false;
        const juce::ScopedValueSetter<bool> guard(g_fromHost, true);
        static_cast<OdinEditor*>(g_editor)->forceValueTreeOntoComponents(false);
    }

    juce::Graphics g(*g_framebuffer);
    g.fillAll(juce::Colours::black);
    if (g_scale != 1.0f)
        g.addTransform(juce::AffineTransform::scale(g_scale));
    g_editor->paintEntireComponent(g, true);
}

EMSCRIPTEN_KEEPALIVE
uint8_t* odin2_ui_get_fb()
{
    if (!g_framebuffer) return nullptr;
    juce::Image::BitmapData bmp(*g_framebuffer, juce::Image::BitmapData::readOnly);
    return bmp.data;
}

EMSCRIPTEN_KEEPALIVE
int odin2_ui_get_width()  { return g_fbWidth; }

EMSCRIPTEN_KEEPALIVE
int odin2_ui_get_height() { return g_fbHeight; }

// ── Mouse events ──

static juce::ModifierKeys modsFromJS(int mods, bool isDown = false)
{
    int flags = 0;
    if (mods & 1) flags |= juce::ModifierKeys::shiftModifier;
    if (mods & 2) flags |= juce::ModifierKeys::ctrlModifier;
    if (mods & 4) flags |= juce::ModifierKeys::altModifier;
    if (mods & 8) flags |= juce::ModifierKeys::commandModifier;
    if (isDown)   flags |= juce::ModifierKeys::leftButtonModifier;
    return juce::ModifierKeys(flags);
}

EMSCRIPTEN_KEEPALIVE
void odin2_ui_on_mouse_down(int x, int y, int mods)
{
    sendButton({ { (float)x / g_scale, (float)y / g_scale }, modsFromJS(mods, true) });
}

EMSCRIPTEN_KEEPALIVE
void odin2_ui_on_mouse_up(int x, int y, int mods)
{
    sendButton({ { (float)x / g_scale, (float)y / g_scale }, modsFromJS(mods, false) });
}

EMSCRIPTEN_KEEPALIVE
void odin2_ui_on_mouse_move(int x, int y, int mods)
{
    sendMouse({ { (float)x / g_scale, (float)y / g_scale }, modsFromJS(mods, (mods & 16) != 0) });
}

EMSCRIPTEN_KEEPALIVE
void odin2_ui_on_mouse_wheel(int x, int y, float deltaX, float deltaY)
{
    if (!g_editor) return;
    auto* peer = g_editor->getPeer();
    if (!peer) return;
    auto pos = juce::Point<float>((float)x / g_scale, (float)y / g_scale);
    auto time = (juce::int64)juce::Time::currentTimeMillis();
    peer->handleMouseWheel(juce::MouseInputSource::InputSourceType::mouse,
                           pos, time,
                           juce::MouseWheelDetails{deltaX, deltaY, false, false});
}

// ── Parameter access ──

EMSCRIPTEN_KEEPALIVE
void odin2_ui_set_param(int index, float value)
{
    if (!g_processor) return;
    auto& params = g_processor->getParameters();
    if (index >= 0 && index < params.size())
    {
        // setValue() alone tells no knob in the editor.
        const juce::ScopedValueSetter<bool> guard(g_fromHost, true);
        params[index]->setValueNotifyingHost(value);
    }
}

// Returns 0 when Odin2 has no such selector.
EMSCRIPTEN_KEEPALIVE
int odin2_ui_set_selector(const char* treeName, const char* propertyName, double value)
{
    if (!g_processor || !*treeName || !*propertyName) return 0;
    auto tree = g_processor->m_value_tree.state.getChildWithName(juce::Identifier(treeName));
    const juce::Identifier property(propertyName);
    if (!tree.isValid() || !isSelector(tree, property)) return 0;
    const juce::ScopedValueSetter<bool> guard(g_fromHost, true);
    if (value == (double)(int)value) tree.setProperty(property, (int)value, nullptr);
    else tree.setProperty(property, (float)value, nullptr);
    g_selectorsChanged = true;
    return 1;
}

EMSCRIPTEN_KEEPALIVE
float odin2_ui_get_param(int index)
{
    if (!g_processor) return 0.0f;
    auto& params = g_processor->getParameters();
    if (index >= 0 && index < params.size())
        return params[index]->getValue();
    return 0.0f;
}

EMSCRIPTEN_KEEPALIVE
int odin2_ui_get_param_count()
{
    if (!g_processor) return 0;
    return g_processor->getParameters().size();
}

// ── Program access ──

EMSCRIPTEN_KEEPALIVE
int odin2_ui_get_program() { return g_processor ? g_processor->getCurrentProgram() : 0; }

EMSCRIPTEN_KEEPALIVE
void odin2_ui_set_program(int p) { if (g_processor) g_processor->setCurrentProgram(p); }

EMSCRIPTEN_KEEPALIVE
int odin2_ui_get_program_count() { return g_processor ? g_processor->getNumPrograms() : 0; }

// ── Cleanup ──

EMSCRIPTEN_KEEPALIVE
void odin2_ui_shutdown()
{
    if (g_processor && g_paramForwarder) {
        auto& params = g_processor->getParameters();
        for (auto* p : params)
            p->removeListener(g_paramForwarder);
    }
    if (g_processor && g_selectorForwarder) g_processor->m_value_tree.state.removeListener(g_selectorForwarder);
    delete g_selectorForwarder; g_selectorForwarder = nullptr;
    g_selectorsChanged = false;
    g_questionOpen = g_sendAgain = false;
    g_answers.clear();
    juce::ModalComponentManager::getInstance()->cancelAllModalComponents(); // an open menu is a child of the editor
    juce_wasm_dispatch_messages();
    g_sendAgain = false;
    delete g_paramForwarder; g_paramForwarder = nullptr;
    delete g_editor;   g_editor = nullptr;
    delete g_processor; g_processor = nullptr;
    delete g_framebuffer; g_framebuffer = nullptr;
}

} // extern "C"
