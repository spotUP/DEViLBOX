/*
 * SurgeUIBridge.cpp — WASM framebuffer bridge for Surge XT UI
 * Follows the proven OBXf/Dexed/Helm pattern: JUCE editor → software framebuffer → WASM exports.
 */

#include <emscripten.h>

#include <juce_core/juce_core.h>
#include <juce_audio_basics/juce_audio_basics.h>
#include <juce_data_structures/juce_data_structures.h>
#include <juce_events/juce_events.h>
#include <juce_graphics/juce_graphics.h>
#include <juce_gui_basics/juce_gui_basics.h>
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_audio_utils/juce_audio_utils.h>

#include "SurgeSynthProcessor.h"
#include "SurgeSynthEditor.h"

static float g_scale = 1.0f;
static bool g_fromHost = false; // a value the page hands in is not reported back
static SurgeSynthProcessor* g_processor = nullptr;
static juce::AudioProcessorEditor* g_editor = nullptr;
static juce::Image* g_framebuffer = nullptr;
static int g_fbWidth  = 913;
static int g_fbHeight = 569;
static juce::MemoryBlock g_startPatch; // what a new Surge holds, for an instrument whose patch is taken away

extern "C" void juce_wasm_dispatch_messages();

// ParamForwarder: catches JUCE param changes and sends to JS
class ParamForwarder : public juce::AudioProcessorParameter::Listener
{
public:
    void parameterValueChanged(int parameterIndex, float newValue) override
    {
        if (g_fromHost) return;
        EM_ASM({
            if (typeof window !== 'undefined' && window._surgeUIParamCallback)
                window._surgeUIParamCallback($0, $1);
        }, parameterIndex, (double)newValue);
    }
    void parameterGestureChanged(int, bool) override {}
};

static ParamForwarder* g_paramForwarder = nullptr;

// Surge opens its menus in windows of their own, which nothing draws here. The linker sends the calls to these
// (--wrap in CMakeLists.txt), which open the menu inside the editor.
static juce::PopupMenu::Options insideEditor(const juce::PopupMenu::Options& options)
{
    return g_editor ? options.withParentComponent(g_editor) : options;
}

// Surge queues the effect, oscillator type and wavetable of a new value for its audio thread. No audio runs here: until
// this is called the new effect type stands on the parameters of the old effect, and drawing it reads out of bounds.
static void finishQueuedChanges()
{
    g_processor->surge->processAudioThreadOpsWhenAudioEngineUnavailable();
}

extern "C" {

void __real__ZN4juce9PopupMenu13showMenuAsyncERKNS0_7OptionsE(juce::PopupMenu*, const juce::PopupMenu::Options&);
void __wrap__ZN4juce9PopupMenu13showMenuAsyncERKNS0_7OptionsE(juce::PopupMenu* menu, const juce::PopupMenu::Options& options)
{
    __real__ZN4juce9PopupMenu13showMenuAsyncERKNS0_7OptionsE(menu, insideEditor(options));
}

void __real__ZN4juce9PopupMenu13showMenuAsyncERKNS0_7OptionsENSt3__28functionIFviEEE(
    juce::PopupMenu*, const juce::PopupMenu::Options&, std::function<void(int)>);
void __wrap__ZN4juce9PopupMenu13showMenuAsyncERKNS0_7OptionsENSt3__28functionIFviEEE(
    juce::PopupMenu* menu, const juce::PopupMenu::Options& options, std::function<void(int)> picked)
{
    __real__ZN4juce9PopupMenu13showMenuAsyncERKNS0_7OptionsENSt3__28functionIFviEEE(menu, insideEditor(options), std::move(picked));
}

static void surge_ui_init_common(float scale)
{
    if (scale < 1.0f) scale = 1.0f;
    if (scale > 4.0f) scale = 4.0f;
    g_scale = scale;

    juce::MessageManager::getInstance();

    g_processor = new SurgeSynthProcessor();

    // Prepare the processor with a dummy audio configuration
    g_processor->prepareToPlay(44100.0, 512);
    g_processor->getStateInformation(g_startPatch);

    // Attach parameter forwarder
    g_paramForwarder = new ParamForwarder();
    auto& params = g_processor->getParameters();
    for (auto* p : params)
        p->addListener(g_paramForwarder);

    // The host order is not Surge's own: macros come first and the rest goes by group. Tell the page the engine id
    // (what setParameter of the Surge engine takes) of each; -1 for a macro and the bypass, which have none.
    EM_ASM({ window._surgeParamIds = []; });
    for (auto* p : params)
    {
        auto* own = dynamic_cast<SurgeParamToJuceParamAdapter*>(p);
        EM_ASM({ window._surgeParamIds.push($0); }, own ? own->p->id : -1);
    }

    g_editor = g_processor->createEditor();
    juce_wasm_dispatch_messages();

    if (g_editor)
    {
        int nativeW = g_editor->getWidth();
        int nativeH = g_editor->getHeight();
        if (nativeW <= 0) nativeW = 913;
        if (nativeH <= 0) nativeH = 569;

        g_editor->addToDesktop(0);
        g_editor->setVisible(true);
        juce_wasm_dispatch_messages();

        g_fbWidth  = (int)(nativeW * g_scale);
        g_fbHeight = (int)(nativeH * g_scale);
    }

    g_framebuffer = new juce::Image(juce::Image::ARGB, g_fbWidth, g_fbHeight, true);
    EM_ASM({ console.log("[SurgeUI WASM] Init: " + $0 + "x" + $1 + " scale=" + $2); },
           g_fbWidth, g_fbHeight, (double)g_scale);
}

EMSCRIPTEN_KEEPALIVE void surge_ui_init() { surge_ui_init_common(1.0f); }
EMSCRIPTEN_KEEPALIVE void surge_ui_init_scaled(float scale) { surge_ui_init_common(scale); }

EMSCRIPTEN_KEEPALIVE
void surge_ui_tick()
{
    if (!g_editor || !g_framebuffer) return;
    juce_wasm_dispatch_messages();
    finishQueuedChanges();
    // Surge redraws changed controls from a timer. Timers need a thread and never fire here.
    static_cast<SurgeSynthEditor*>(g_editor)->idle();
    juce::Graphics g(*g_framebuffer);
    g.fillAll(juce::Colours::black);
    if (g_scale != 1.0f)
        g.addTransform(juce::AffineTransform::scale(g_scale));
    g_editor->paintEntireComponent(g, true);
}

EMSCRIPTEN_KEEPALIVE uint8_t* surge_ui_get_fb()
{
    if (!g_framebuffer) return nullptr;
    juce::Image::BitmapData bmp(*g_framebuffer, juce::Image::BitmapData::readOnly);
    return bmp.data;
}

EMSCRIPTEN_KEEPALIVE int surge_ui_get_width()  { return g_fbWidth; }
EMSCRIPTEN_KEEPALIVE int surge_ui_get_height() { return g_fbHeight; }

// Mouse events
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

static void sendMouse(int x, int y, juce::ModifierKeys mods)
{
    if (!g_editor) return;
    auto* peer = g_editor->getPeer();
    if (!peer) return;
    juce::ModifierKeys::currentModifiers = mods; // as a native window does; a menu picks nothing without it
    const auto pos = juce::Point<float>((float)x / g_scale, (float)y / g_scale);
    juce::Desktop::setMousePosition(g_editor->localPointToGlobal(pos).roundToInt()); // some menus open at the pointer
    peer->handleMouseEvent(juce::MouseInputSource::InputSourceType::mouse, pos, mods, 0.0f, 0.0f,
                           (juce::int64)juce::Time::currentTimeMillis());
}

EMSCRIPTEN_KEEPALIVE void surge_ui_on_mouse_down(int x, int y, int mods) { sendMouse(x, y, modsFromJS(mods, true)); }
EMSCRIPTEN_KEEPALIVE void surge_ui_on_mouse_up(int x, int y, int mods)   { sendMouse(x, y, modsFromJS(mods, false)); }
EMSCRIPTEN_KEEPALIVE void surge_ui_on_mouse_move(int x, int y, int mods) { sendMouse(x, y, modsFromJS(mods, (mods & 16) != 0)); }

EMSCRIPTEN_KEEPALIVE void surge_ui_on_mouse_wheel(int x, int y, float dx, float dy)
{
    if (!g_editor) return;
    auto* peer = g_editor->getPeer();
    if (!peer) return;
    auto pos = juce::Point<float>((float)x / g_scale, (float)y / g_scale);
    auto time = (juce::int64)juce::Time::currentTimeMillis();
    peer->handleMouseWheel(juce::MouseInputSource::InputSourceType::mouse,
                           pos, time,
                           juce::MouseWheelDetails{dx, dy, false, false});
}

// Parameter access
EMSCRIPTEN_KEEPALIVE void surge_ui_set_param(int idx, float val)
{
    if (!g_processor) return;
    auto& params = g_processor->getParameters();
    if (idx >= 0 && idx < (int)params.size())
    {
        const juce::ScopedValueSetter<bool> guard(g_fromHost, true);
        params[idx]->setValue(val);
        finishQueuedChanges(); // a new effect type resets its parameters: the next value must come after that
    }
}

// A whole .fxp file, as SurgeWASM.cpp takes it: the 60-byte VST2 header is dropped. No data: the patch of a new Surge.
EMSCRIPTEN_KEEPALIVE void surge_ui_load_patch(const uint8_t* data, int length)
{
    if (!g_processor) return;
    const juce::ScopedValueSetter<bool> guard(g_fromHost, true);
    if (length <= 0)
    {
        g_processor->surge->loadRaw(g_startPatch.getData(), (int)g_startPatch.getSize(), false);
    }
    else
    {
        if (length > 60 && std::memcmp(data, "CcnK", 4) == 0 && std::memcmp(data + 8, "FPCh", 4) == 0 &&
            std::memcmp(data + 16, "cjs3", 4) == 0)
        {
            data += 60;
            length -= 60;
        }
        g_processor->surge->loadRaw(data, length, true);
    }
    finishQueuedChanges();
}

EMSCRIPTEN_KEEPALIVE float surge_ui_get_param(int idx)
{
    if (!g_processor) return 0.0f;
    auto& params = g_processor->getParameters();
    if (idx >= 0 && idx < (int)params.size())
        return params[idx]->getValue();
    return 0.0f;
}

EMSCRIPTEN_KEEPALIVE int surge_ui_get_param_count()
{
    if (!g_processor) return 0;
    return (int)g_processor->getParameters().size();
}

// Programs / presets
EMSCRIPTEN_KEEPALIVE int surge_ui_get_program() { return g_processor ? g_processor->getCurrentProgram() : 0; }
EMSCRIPTEN_KEEPALIVE void surge_ui_set_program(int p) {
    if (g_processor) {
        g_processor->setCurrentProgram(p);
        if (g_editor) g_editor->repaint();
    }
}
EMSCRIPTEN_KEEPALIVE int surge_ui_get_program_count() { return g_processor ? g_processor->getNumPrograms() : 0; }

static char g_program_name_buf[256];
EMSCRIPTEN_KEEPALIVE const char* surge_ui_get_program_name(int p) {
    if (!g_processor) return "";
    juce::String name = g_processor->getProgramName(p);
    strncpy(g_program_name_buf, name.toRawUTF8(), 255);
    g_program_name_buf[255] = 0;
    return g_program_name_buf;
}

EMSCRIPTEN_KEEPALIVE void surge_ui_shutdown()
{
    if (g_processor && g_paramForwarder) {
        auto& params = g_processor->getParameters();
        for (auto* p : params)
            p->removeListener(g_paramForwarder);
    }
    delete g_paramForwarder; g_paramForwarder = nullptr;
    delete g_editor; g_editor = nullptr;
    delete g_processor; g_processor = nullptr;
    delete g_framebuffer; g_framebuffer = nullptr;
}

} // extern "C"
