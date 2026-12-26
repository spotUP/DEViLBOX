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
#include "SurgeGUIEditor.h"
#include "SkinSupport.h"
#include "SurgeImageStore.h"
#include "airwindows/AirWindowsEffect.h"
#include "SurgeGUICallbackInterfaces.h"
#include "SurgeGUIEditorTags.h"
#include "UserDefaults.h"
#include "widgets/ModulatableSlider.h"

#include <map>
#include <string>
#include <string_view>

static float g_scale = 1.0f;
static bool g_fromHost = false; // a value the page hands in is not reported back
static SurgeSynthProcessor* g_processor = nullptr;
static juce::AudioProcessorEditor* g_editor = nullptr;
static juce::Image* g_framebuffer = nullptr;
static int g_fbWidth  = 913;
static int g_fbHeight = 569;
static juce::MemoryBlock g_startPatch; // what a new Surge holds, for an instrument whose patch is taken away

static void* g_saved = nullptr;       // the patch as last read by surge_ui_take_patch, owned by Surge
static std::string g_shape;           // that patch without the values of its parameters

extern "C" void juce_wasm_dispatch_messages();

// Surge picks a skin only from its own menu: the window inside the plug-in editor and its skin call are private there.
// Naming a private member in an explicit instantiation is allowed, so the vendored source stays as it is.
template <typename Tag, typename Tag::Type member> struct Reach
{
    friend typename Tag::Type reach(Tag) { return member; }
};
struct SurgeWindow
{
    using Type = std::unique_ptr<SurgeGUIEditor> SurgeSynthEditor::*;
    friend Type reach(SurgeWindow);
};
struct ShowSkin
{
    using Type = void (SurgeGUIEditor::*)(const Surge::GUI::SkinDB::Entry&);
    friend Type reach(ShowSkin);
};
template struct Reach<SurgeWindow, &SurgeSynthEditor::sge>;
template struct Reach<ShowSkin, &SurgeGUIEditor::setupSkinFromEntry>;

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

// What JUCE asked to draw again since the last frame, in editor coordinates. The window of this build ignores such
// requests; the image cache of the editor is asked first and keeps them here. It holds no picture.
static juce::RectangleList<int> g_dirty;
class DirtyArea : public juce::CachedComponentImage
{
public:
    void paint(juce::Graphics& g) override { g_editor->paintEntireComponent(g, true); }
    bool invalidateAll() override { return invalidate(g_editor->getLocalBounds()); }
    bool invalidate(const juce::Rectangle<int>& area) override { g_dirty.add(area); return false; }
    void releaseResources() override {}
};

// Surge reads some of what it draws only while painting and asks for no repaint when that changes: a slider that
// another control switches off, a hover that ended under a menu. So the whole editor is drawn once more when an input
// has come to rest; never during a drag.
static constexpr int RESTING_FRAMES = 8;
static int g_framesToWholePaint = 0;

// Surge opens its menus in windows of their own, which nothing draws here. The linker sends the calls to these
// (--wrap in CMakeLists.txt), which open the menu inside the editor.
// The patch menu also names the folders of a computer: there are none here, and a file or setting saved here is lost.
static juce::PopupMenu withoutFileEntries(const juce::PopupMenu& menu)
{
    static const juce::StringArray dropped {
        "Set Current Patch as Default", "Save Patch", "Load Patch from File...", "Refresh Patch Browser", "Open User Patches Folder...",
        "Open Factory Patches Folder...", "Open Third Party Patches Folder...", "Export favorites to...", "Load favorites from..."};
    juce::PopupMenu kept(menu); // with its look
    kept.clear();
    for (juce::PopupMenu::MenuItemIterator it(menu); it.next();)
        if (!dropped.contains(it.getItem().text, true)) kept.addItem(it.getItem());
    return kept;
}

static juce::PopupMenu::Options insideEditor(const juce::PopupMenu::Options& options)
{
    return g_editor ? options.withParentComponent(g_editor) : options;
}

// Surge queues the effect, oscillator type and wavetable of a new value for its audio thread. No audio runs here: until
// this is called the new effect type stands on the parameters of the old effect, and drawing it reads out of bounds.
static void finishQueuedChanges()
{
    auto* surge = g_processor->surge.get();
    surge->processAudioThreadOpsWhenAudioEngineUnavailable();

    // A patch picked in the editor goes into the song whole, also the one that is on already: it takes the turned knobs
    // back. Surge clears its mark when it redraws.
    static bool seen = false;
    if (surge->patch_loaded && !seen && !g_fromHost) g_shape.clear();
    seen = surge->patch_loaded;

    // Airwindows gives its knobs the names and values of the picked effect in its audio process(), which never runs here
    for (int slot = 0; slot < n_fx_slots; ++slot)
    {
        auto* airwindows = dynamic_cast<AirWindowsEffect*>(surge->fx[slot].get());
        if (!airwindows) continue;
        auto& choice = surge->storage.getPatch().fx[slot].p[0];
        const bool loaded = choice.user_data == nullptr; // a patch or a new effect type: its values stay
        if (airwindows->airwin && !loaded && choice.val.i == airwindows->lastSelected) continue;
        airwindows->setupSubFX(choice.val.i, loaded);
        surge->refresh_editor = true;
    }
}

// A file saved here is gone with the page, so Store stays hidden; the song keeps the patch. The patch browser and its
// arrows wait for the patches (surge_ui_set_patches). Surge shows them all again whenever it builds its window anew.
static void showPatchBrowser(juce::Component& parent)
{
    const bool filled = !g_processor->surge->storage.patch_list.empty();
    for (auto* child : parent.getChildren())
    {
        auto* tagged = dynamic_cast<Surge::GUI::IComponentTagValue*>(child);
        const int tag = tagged ? (int)tagged->getTag() : -1;
        if (tag == tag_store)
            child->setVisible(false);
        else if (tag == tag_patchname || tag == tag_mp_category || tag == tag_mp_patch)
            child->setVisible(filled);
        else
            showPatchBrowser(*child);
    }
}

// loadRaw leaves the name of the patch before it: Surge takes the name from the file. A song has it in the patch only.
static void readPatchName(const uint8_t* data, int length)
{
    std::string_view text((const char*)data, (size_t)length); // binary before and after the XML
    const auto start = text.find("<meta "), end = text.find('>', start);
    if (end == std::string_view::npos) return;
    text = text.substr(start, end - start);
    const auto meta = juce::parseXML(juce::String::fromUTF8(text.data(), (int)text.size()).trimCharactersAtEnd("/ ") + "/>");
    if (!meta) return;
    auto& patch = g_processor->surge->storage.getPatch();
    patch.name = meta->getStringAttribute("name").toStdString();
    patch.category = meta->getStringAttribute("category").toStdString();
}

// Points the browser at the patch that is on, by the name and category it holds; at Surge's start patch when it is none
// of the list, because Surge reads the list at this place without a check.
static void findPatchInList()
{
    auto* surge = g_processor->surge.get();
    auto& storage = surge->storage;
    const auto find = [&](const std::string& name, const std::string& category) {
        for (int i = 0; i < (int)storage.patch_list.size(); ++i)
            if (storage.patch_list[i].name == name && storage.patch_category[storage.patch_list[i].category].name == category) return i;
        return -1;
    };
    if (storage.patch_list.empty()) return;
    int place = find(storage.getPatch().name, storage.getPatch().category);
    if (place < 0) place = std::max(0, find(storage.initPatchName, storage.initPatchCategory));
    surge->patchid = place;
    surge->current_category_id = storage.patch_list[place].category;
    surge->refresh_editor = true;
}

// The patch without value="..." and type="...": what is left changes with a modulation, a macro, a step sequence, tempo
// sync or a wavetable, but not with a plain parameter, which the page hears of on its own.
static std::string shapeOf(std::string patch)
{
    // The header holds the length of the text at byte 4, which differs between "0.5" and "0.25"
    if (patch.compare(0, 4, "sub3") == 0 && patch.size() >= 8) patch.replace(4, 4, 4, '\0');
    for (const char* name : {" value=\"", " type=\""})
    {
        std::string rest;
        size_t from = 0;
        for (size_t at; (at = patch.find(name, from)) != std::string::npos;)
        {
            rest.append(patch, from, at - from);
            const size_t end = patch.find('"', at + std::strlen(name));
            from = end == std::string::npos ? patch.size() : end + 1;
        }
        patch = rest.append(patch, from, std::string::npos);
    }
    return patch;
}

// The key of a KeyboardEvent, 0 for one JUCE has no use for.
static int keyCodeFromJS(const juce::String& key)
{
    using K = juce::KeyPress;
    static const std::map<juce::String, int> named {
        {"Enter", K::returnKey}, {"Escape", K::escapeKey}, {"Backspace", K::backspaceKey}, {"Delete", K::deleteKey}, {"Tab", K::tabKey},
        {"ArrowLeft", K::leftKey}, {"ArrowRight", K::rightKey}, {"ArrowUp", K::upKey}, {"ArrowDown", K::downKey},
        {"Home", K::homeKey}, {"End", K::endKey}, {"PageUp", K::pageUpKey}, {"PageDown", K::pageDownKey}};
    if (key.length() == 1) return (int)juce::CharacterFunctions::toUpperCase(key[0]);
    const auto it = named.find(key);
    return it == named.end() ? 0 : it->second;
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
    auto kept = withoutFileEntries(*menu);
    __real__ZN4juce9PopupMenu13showMenuAsyncERKNS0_7OptionsENSt3__28functionIFviEEE(&kept, insideEditor(options), std::move(picked));
}

// The picture has the size of the window, which a skin sets.
static void fitFramebuffer()
{
    const int width = juce::roundToInt((float)g_editor->getWidth() * g_scale);
    const int height = juce::roundToInt((float)g_editor->getHeight() * g_scale);
    if (width <= 0 || height <= 0 || (width == g_fbWidth && height == g_fbHeight)) return;
    g_fbWidth = width;
    g_fbHeight = height;
    *g_framebuffer = juce::Image(juce::Image::ARGB, width, height, true);
    g_dirty = g_editor->getLocalBounds();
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

    // Surge moves a slider at 30% of the mouse unless the user picks another sensitivity in its menu. Here the handle follows the mouse.
    using Slider = Surge::Widgets::ModulatableSlider;
    Slider::sliderMoveRateState = (Slider::MoveRateState)Surge::Storage::getUserDefaultValue(
        &g_processor->surge->storage, Surge::Storage::SliderMoveRateState, (int)Slider::kExact);

    g_editor = g_processor->createEditor();
    juce_wasm_dispatch_messages();

    if (g_editor)
    {
        g_editor->setCachedComponentImage(new DirtyArea()); // the editor owns it
        g_dirty = g_editor->getLocalBounds();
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

// Returns the box of the picture that was drawn again as four ints (x, y, width, height), null when nothing changed.
EMSCRIPTEN_KEEPALIVE
const int* surge_ui_tick()
{
    if (!g_editor || !g_framebuffer) return nullptr;
    juce_wasm_dispatch_messages();
    finishQueuedChanges();
    // Surge redraws changed controls from a timer. Timers need a thread and never fire here.
    static_cast<SurgeSynthEditor*>(g_editor)->idle();
    showPatchBrowser(*g_editor);
    fitFramebuffer();
    if (g_framesToWholePaint > 0 && --g_framesToWholePaint == 0) g_dirty = g_editor->getLocalBounds();

    juce::RectangleList<int> area;
    for (const auto& dirty : g_dirty)
        area.add((dirty.toFloat() * g_scale).getSmallestIntegerContainer());
    g_dirty.clear(); // before painting: what a paint asks for belongs to the next frame
    if (!area.clipTo(g_framebuffer->getBounds())) return nullptr;

    juce::Graphics g(*g_framebuffer);
    g.reduceClipRegion(area);
    g.fillAll(juce::Colours::black);
    if (g_scale != 1.0f)
        g.addTransform(juce::AffineTransform::scale(g_scale));
    g_editor->paintEntireComponent(g, true);

    static int box[4];
    const auto bounds = area.getBounds();
    box[0] = bounds.getX(); box[1] = bounds.getY(); box[2] = bounds.getWidth(); box[3] = bounds.getHeight();
    return box;
}

// Shows the skin in this folder of the module's file system, "" for the built-in one. Returns 0 and leaves the window
// as it is when Surge refuses the skin: its own call would go to the built-in one and open an alert.
EMSCRIPTEN_KEEPALIVE int surge_ui_set_skin(const char* folder)
{
    if (!g_editor) return 0;
    auto& window = static_cast<SurgeSynthEditor*>(g_editor)->*reach(SurgeWindow());
    auto* skins = Surge::GUI::SkinDB::get();
    auto entry = skins->getDefaultSkinEntry();
    const std::string path(folder);
    if (!path.empty())
    {
        const size_t slash = path.find_last_of('/');
        entry = {};
        entry.rootType = Surge::GUI::USER;
        entry.root = path.substr(0, slash + 1);
        entry.name = path.substr(slash + 1) + "/";
        entry.parseable = true;

        auto pictures = std::make_shared<SurgeImageStore>();
        pictures->setupBuiltinBitmaps();
        if (!Surge::GUI::Skin(entry.root, entry.name).reloadSkin(pictures))
        {
            std::fprintf(stderr, "[SurgeUI WASM] Skin refused: %s\n", skins->getAndResetErrorString().c_str());
            return 0;
        }
    }
    (window.get()->*reach(ShowSkin()))(entry);
    juce_wasm_dispatch_messages();
    return 1;
}

// Fills the patch browser from <folder>/patches_factory in the module's file system. Returns the number of patches. The
// patch that is on stays.
EMSCRIPTEN_KEEPALIVE int surge_ui_set_patches(const char* folder)
{
    if (!g_processor) return 0;
    auto& storage = g_processor->surge->storage;
    storage.datapath = string_to_path(folder);
    storage.createUserDirectory(); // search and favourites keep their list there
    storage.refresh_patchlist();
    findPatchInList();
    return (int)storage.patch_list.size();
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
    // 32: the right button is the one held. Surge opens every control's own menu (edit value, modulation,
    // MIDI learn) on it; without it those menus cannot be reached.
    if (isDown)   flags |= (mods & 32) ? juce::ModifierKeys::rightButtonModifier : juce::ModifierKeys::leftButtonModifier;
    return juce::ModifierKeys(flags);
}

static void sendMouse(int x, int y, juce::ModifierKeys mods)
{
    if (!g_editor) return;
    auto* peer = g_editor->getPeer();
    if (!peer) return;
    g_framesToWholePaint = RESTING_FRAMES;
    juce::ModifierKeys::currentModifiers = mods; // as a native window does; a menu picks nothing without it
    const auto pos = juce::Point<float>((float)x / g_scale, (float)y / g_scale);
    juce::Desktop::setMousePosition(g_editor->localPointToGlobal(pos).roundToInt()); // some menus open at the pointer
    peer->handleMouseEvent(juce::MouseInputSource::InputSourceType::mouse, pos, mods, 0.0f, 0.0f,
                           (juce::int64)juce::Time::currentTimeMillis());
}

EMSCRIPTEN_KEEPALIVE void surge_ui_on_mouse_down(int x, int y, int mods) { sendMouse(x, y, modsFromJS(mods, true)); }
EMSCRIPTEN_KEEPALIVE void surge_ui_on_mouse_up(int x, int y, int mods)   { sendMouse(x, y, modsFromJS(mods, false)); }
EMSCRIPTEN_KEEPALIVE void surge_ui_on_mouse_move(int x, int y, int mods) { sendMouse(x, y, modsFromJS(mods, (mods & 48) != 0)); }

EMSCRIPTEN_KEEPALIVE void surge_ui_on_mouse_wheel(int x, int y, float dx, float dy)
{
    if (!g_editor) return;
    auto* peer = g_editor->getPeer();
    if (!peer) return;
    g_framesToWholePaint = RESTING_FRAMES;
    auto pos = juce::Point<float>((float)x / g_scale, (float)y / g_scale);
    auto time = (juce::int64)juce::Time::currentTimeMillis();
    peer->handleMouseWheel(juce::MouseInputSource::InputSourceType::mouse,
                           pos, time,
                           juce::MouseWheelDetails{dx, dy, false, false});
}

// Keys. The editor has a use for them only while a text field or a menu is open; every other key is the page's.
EMSCRIPTEN_KEEPALIVE int surge_ui_wants_keys()
{
    return juce::Component::getNumCurrentlyModalComponents() > 0
        || dynamic_cast<juce::TextInputTarget*>(juce::Component::getCurrentlyFocusedComponent()) != nullptr;
}

// Takes KeyboardEvent.key and the modifiers of the mouse calls; returns 1 when the editor used the key.
EMSCRIPTEN_KEEPALIVE int surge_ui_on_key(const char* name, int mods)
{
    auto* peer = g_editor ? g_editor->getPeer() : nullptr;
    const auto key = juce::String::fromUTF8(name);
    const int code = keyCodeFromJS(key);
    if (!peer || code == 0) return 0;
    g_framesToWholePaint = RESTING_FRAMES;
    const auto modifiers = modsFromJS(mods);
    const bool shortcut = (mods & 10) != 0 && (mods & 4) == 0; // Control with Alt types a character on some keyboards
    juce::ModifierKeys::currentModifiers = modifiers;
    return peer->handleKeyPress(juce::KeyPress(code, modifiers, key.length() == 1 && !shortcut ? key[0] : 0)) ? 1 : 0;
}

// The whole patch as it stands, for surge_ui_load_patch and for the engine. Returns its length when anything besides
// the value of a parameter changed since the last call, else 0. The bytes are at surge_ui_patch_data.
EMSCRIPTEN_KEEPALIVE int surge_ui_take_patch()
{
    if (!g_processor) return 0;
    auto* surge = g_processor->surge.get();
    // Without the state of the window: an opened tab is not an edit
    const juce::ScopedValueSetter<bool> noWindowState(surge->storage.getPatch().dawExtraState.isPopulated, false);
    const int length = (int)surge->saveRaw(&g_saved);
    auto shape = shapeOf(std::string((const char*)g_saved, (size_t)length));
    if (shape == g_shape) return 0;
    g_shape = std::move(shape);
    return length;
}

EMSCRIPTEN_KEEPALIVE const void* surge_ui_patch_data() { return g_saved; }

// Parameter access
EMSCRIPTEN_KEEPALIVE void surge_ui_set_param(int idx, float val)
{
    if (!g_processor) return;
    auto& params = g_processor->getParameters();
    if (idx >= 0 && idx < (int)params.size())
    {
        const juce::ScopedValueSetter<bool> guard(g_fromHost, true);
        params[idx]->setValue(val);
        g_framesToWholePaint = RESTING_FRAMES;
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
        readPatchName(data, length);
    }
    findPatchInList();
    finishQueuedChanges();
    g_framesToWholePaint = RESTING_FRAMES;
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
