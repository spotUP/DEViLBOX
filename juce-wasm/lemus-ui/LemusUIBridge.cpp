/*
 * LemusUIBridge.cpp — WASM framebuffer bridge for the lemus machines' own JUCE panels, one build per machine.
 * Same shape as ../obxf-ui/OBXfUIBridge.cpp. Nothing here knows a machine: see LemusMachine.h.
 *
 * To the page: window._lemusUIParamCallback(index, value) in the table's units (lemusMachines.ts), and
 * window._lemusUIMidiCallback('noteOn' | 'noteOff', midi, velocity).
 */
#include <emscripten.h>

#include "LemusMachine.h"

static float g_scale = 1.0f;
static std::unique_ptr<LemusMachine> g_machine;
static std::unique_ptr<juce::Image> g_framebuffer;

// Defined in libjuce-wasm.a (juce_Messaging_wasm.cpp)
extern "C" void juce_wasm_dispatch_messages();

#include "../common/DirtyPaint.h"
#include "../common/MenusInEditor.h"

void lemusValueChanged(int index, float value)
{
    EM_ASM({
        if (typeof window !== 'undefined' && window._lemusUIParamCallback)
            window._lemusUIParamCallback($0, $1);
    }, index, (double)value);
}

void lemusNoteChanged(int midi, bool down)
{
    EM_ASM({
        if (typeof window !== 'undefined' && window._lemusUIMidiCallback)
            window._lemusUIMidiCallback($1 ? 'noteOn' : 'noteOff', $0, $1 ? 100 : 0);
    }, midi, down ? 1 : 0);
}

static juce::ModifierKeys modsFromJS(int mods, bool isDown)
{
    int flags = 0;
    if (mods & 1) flags |= juce::ModifierKeys::shiftModifier;
    if (mods & 2) flags |= juce::ModifierKeys::ctrlModifier;
    if (mods & 4) flags |= juce::ModifierKeys::altModifier;
    if (mods & 8) flags |= juce::ModifierKeys::commandModifier;
    if (isDown)   flags |= (mods & 32) ? juce::ModifierKeys::rightButtonModifier : juce::ModifierKeys::leftButtonModifier;
    return juce::ModifierKeys(flags);
}

extern "C" {

// The picture's pixels per view pixel. Also called when the room for the panel changes.
EMSCRIPTEN_KEEPALIVE
void lemus_ui_set_scale(float scale)
{
    if (!g_machine) return;
    g_scale = juce::jlimit(1.0f, 4.0f, scale);
    auto& view = g_machine->view();
    g_framebuffer = std::make_unique<juce::Image>(juce::Image::ARGB, juce::roundToInt(view.getWidth() * g_scale),
                                                  juce::roundToInt(view.getHeight() * g_scale), true);
    g_dirty = view.getLocalBounds();
}

EMSCRIPTEN_KEEPALIVE
void lemus_ui_init_scaled(float scale)
{
    juce::MessageManager::getInstance();
    g_machine = createLemusMachine();
    juce_wasm_dispatch_messages();

    auto& view = g_machine->view();
    keepDirtyArea(view);
    view.addToDesktop(0); // the window the mouse events go through
    view.setVisible(true);
    juce_wasm_dispatch_messages();
    lemus_ui_set_scale(scale);
}

EMSCRIPTEN_KEEPALIVE
void lemus_ui_init() { lemus_ui_init_scaled(1.0f); }

EMSCRIPTEN_KEEPALIVE
const int* lemus_ui_tick()
{
    if (!g_machine || !g_framebuffer) return nullptr;
    juce_wasm_dispatch_messages();
    g_machine->idle(); // JUCE timers need a thread and never fire here
    return paintDirty(g_machine->view(), *g_framebuffer, g_scale);
}

EMSCRIPTEN_KEEPALIVE
uint8_t* lemus_ui_get_fb()
{
    if (!g_framebuffer) return nullptr;
    return juce::Image::BitmapData(*g_framebuffer, juce::Image::BitmapData::readOnly).data;
}

EMSCRIPTEN_KEEPALIVE
int lemus_ui_get_width() { return g_framebuffer ? g_framebuffer->getWidth() : 0; }

EMSCRIPTEN_KEEPALIVE
int lemus_ui_get_height() { return g_framebuffer ? g_framebuffer->getHeight() : 0; }

EMSCRIPTEN_KEEPALIVE
int lemus_ui_get_view_width() { return g_machine ? g_machine->view().getWidth() : 0; }

// ── Mouse and keys; x and y are picture pixels ──

EMSCRIPTEN_KEEPALIVE
void lemus_ui_on_mouse_down(int x, int y, int mods)
{
    inputCame();
    if (g_machine) sendMouse(&g_machine->view(), x, y, g_scale, modsFromJS(mods, true));
}

EMSCRIPTEN_KEEPALIVE
void lemus_ui_on_mouse_up(int x, int y, int mods)
{
    inputCame();
    if (g_machine) sendMouse(&g_machine->view(), x, y, g_scale, modsFromJS(mods, false));
}

EMSCRIPTEN_KEEPALIVE
void lemus_ui_on_mouse_move(int x, int y, int mods)
{
    inputCame();
    if (g_machine) sendMouse(&g_machine->view(), x, y, g_scale, modsFromJS(mods, (mods & (16 | 32)) != 0));
}

EMSCRIPTEN_KEEPALIVE
void lemus_ui_on_mouse_wheel(int x, int y, float deltaX, float deltaY)
{
    inputCame();
    auto* peer = g_machine ? g_machine->view().getPeer() : nullptr;
    if (!peer) return;
    peer->handleMouseWheel(juce::MouseInputSource::InputSourceType::mouse,
                           juce::Point<float>((float)x / g_scale, (float)y / g_scale),
                           (juce::int64)juce::Time::currentTimeMillis(),
                           juce::MouseWheelDetails{deltaX, deltaY, false, false});
}

// Escape: a half drawn cable goes back, keys held by a right click let go.
EMSCRIPTEN_KEEPALIVE
void lemus_ui_on_escape()
{
    inputCame();
    if (g_machine) g_machine->view().keyPressed(juce::KeyPress(juce::KeyPress::escapeKey));
}

// ── Values ── The panel compares what it shows with its values once a frame (idle) and draws what changed, so these
// ask for no paint of their own.

EMSCRIPTEN_KEEPALIVE
void lemus_ui_set_param(int index, float value)
{
    if (g_machine && index >= 0 && index < g_machine->valueCount()) g_machine->setValue(index, value);
}

EMSCRIPTEN_KEEPALIVE
float lemus_ui_get_param(int index)
{
    return g_machine && index >= 0 && index < g_machine->valueCount() ? g_machine->value(index) : 0.0f;
}

EMSCRIPTEN_KEEPALIVE
int lemus_ui_get_param_count() { return g_machine ? g_machine->valueCount() : 0; }

EMSCRIPTEN_KEEPALIVE
void lemus_ui_set_lamps(int bits) { if (g_machine) g_machine->setLamps(bits); }

// One lamp of a meter, 0-1.
EMSCRIPTEN_KEEPALIVE
void lemus_ui_set_level(int index, float level) { if (g_machine) g_machine->setLevel(index, level); }

// Whether the machine's CPU ROM is in the engine: without it the view says so and the firmware's lamps stay dark.
EMSCRIPTEN_KEEPALIVE
void lemus_ui_set_rom(int loaded) { if (g_machine) g_machine->setRom(loaded != 0); }

// ── For the checks ──

// Where a part is, in view pixels ("vco1_pw", "jack:espin", "key:12"); -1, -1 when there is none.
EMSCRIPTEN_KEEPALIVE
const float* lemus_ui_place(const char* part)
{
    static float at[2];
    const auto p = g_machine ? g_machine->place(juce::String::fromUTF8(part)) : juce::Point<float>(-1, -1);
    at[0] = p.x; at[1] = p.y;
    return at;
}

EMSCRIPTEN_KEEPALIVE
int lemus_ui_unmapped_controls() { return g_machine ? g_machine->unmappedControls() : -1; }

EMSCRIPTEN_KEEPALIVE
void lemus_ui_shutdown()
{
    g_machine.reset();
    g_framebuffer.reset();
}

} // extern "C"
