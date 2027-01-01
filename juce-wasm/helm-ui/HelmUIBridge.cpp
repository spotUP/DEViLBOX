/*
 * HelmUIBridge.cpp — WASM framebuffer bridge for Helm UI
 * Follows the proven OBXf/Dexed/Odin2 pattern: JUCE editor → software framebuffer → WASM exports.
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

#include "helm_plugin.h"
#include "helm_editor.h"
#include "synth_gui_interface.h"
#include "global_tool_tip.h"

#include <map>
#include <string>

// Helm queues every value until the next audio block. This module runs no audio, so the bridge empties the queues.
class UiHelmPlugin : public HelmPlugin
{
public:
    void applyQueuedChanges()
    {
        processControlChanges();
        processModulationChanges();
    }
};

static float g_scale = 1.0f;
static UiHelmPlugin* g_processor = nullptr;
static juce::AudioProcessorEditor* g_editor = nullptr;
static juce::Image* g_framebuffer = nullptr;
static int g_fbWidth  = 992;
static int g_fbHeight = 734;

extern "C" void juce_wasm_dispatch_messages();

#include "../common/DirtyPaint.h"

#include "../common/WaitingCalls.h"
// Helm opens its menus (tempo, "Clear Modulation", "Disconnect from ...") without a parent: they are shown in the editor
#include "../common/MenusInEditor.h"

// ── Files ──
// Export and Import open a file window that waits for the user (see WaitingCalls.h). The page has no disk to browse:
// an exported file goes to the page as a download, and the page asks for the file to import.
static const char* const IMPORTED_BANK = "/import/bank.helmbank";
static juce::File g_exported;       // the next tick hands it to the page
static juce::String g_exportedBank; // set while a bank is exported

// The result of a FileChooser is private.
template <auto Member> struct OpenResults
{
    friend juce::Array<juce::URL>& resultsOf(juce::FileChooser& chooser) { return chooser.*Member; }
};
juce::Array<juce::URL>& resultsOf(juce::FileChooser&);
template struct OpenResults<&juce::FileChooser::results>;

static juce::String fileName(const juce::String& name, const char* otherwise)
{
    const auto legal = juce::File::createLegalFileName(name).trim();
    return legal.isEmpty() ? juce::String(otherwise) : legal;
}

static void handOverExport()
{
    juce::MemoryBlock bytes;
    if (g_exported.loadFileAsData(bytes))
        EM_ASM({
            if (typeof window !== 'undefined' && window._helmUIExportCallback)
                window._helmUIExportCallback(UTF8ToString($0), HEAPU8.slice($1, $1 + $2));
        }, g_exported.getFileName().toRawUTF8(), bytes.getData(), (int)bytes.getSize());
    g_exported = juce::File();
}

extern "C" {

void __real__ZN8LoadSave10exportBankEN4juce6StringE(juce::String bank);
void __wrap__ZN8LoadSave10exportBankEN4juce6StringE(juce::String bank)
{
    g_exportedBank = bank;
    __real__ZN8LoadSave10exportBankEN4juce6StringE(bank);
    g_exportedBank.clear();
}

bool __wrap__ZN4juce11FileChooser19browseForFileToSaveEb(juce::FileChooser* chooser, bool)
{
    if (!g_processor) return false;
    // Helm takes the folder and patch names from the path of the file.
    g_exported = juce::File("/export").getChildFile(fileName(g_processor->getFolderName(), "Export"))
                     .getChildFile(g_exportedBank.isNotEmpty()
                                       ? fileName(g_exportedBank, "Bank") + ".helmbank"
                                       : fileName(g_processor->getPatchName(), "Patch") + ".helm");
    g_exported.getParentDirectory().createDirectory();
    g_exported.deleteFile(); // Helm would write a bank behind the old one
    resultsOf(*chooser) = juce::Array<juce::URL>(juce::URL(g_exported));
    return true;
}

bool __wrap__ZN4juce11FileChooser19browseForFileToOpenEPNS_20FilePreviewComponentE(
    juce::FileChooser* chooser, juce::FilePreviewComponent*)
{
    int answer;
    if (answerKnown(answer))
    {
        if (answer != 0) resultsOf(*chooser) = juce::Array<juce::URL>(juce::URL(juce::File(IMPORTED_BANK)));
        return answer != 0;
    }
    const int asked = EM_ASM_INT({
        if (typeof window === 'undefined' || !window._helmUIImportCallback) return 0;
        window._helmUIImportCallback();
        return 1;
    });
    if (asked) questionShown();
    return false;
}

} // extern "C"

// ── A patch picked in Helm's own browser ──
// The arrows beside the patch name, the list behind BROWSE and "Load Init Patch" load a whole patch into the editor.
// The page gets the file as it is and makes it the sound of the instrument, the way a pick in its own preset list
// does; the values of the patch are not reported one by one as if they were turned.
static bool g_loadingPatch = false;
static bool g_patchToReport = false;
static std::string g_patchName;
static std::string g_patchText; // empty: Helm's init patch

extern "C" {
bool __real__ZN9SynthBase12loadFromFileEN4juce4FileE(SynthBase* synth, juce::File patch);
bool __wrap__ZN9SynthBase12loadFromFileEN4juce4FileE(SynthBase* synth, juce::File patch)
{
    g_loadingPatch = true;
    const bool loaded = __real__ZN9SynthBase12loadFromFileEN4juce4FileE(synth, patch);
    g_loadingPatch = false;
    if (loaded)
    {
        g_patchName = patch.getFileNameWithoutExtension().toStdString();
        g_patchText = patch.loadFileAsString().toStdString();
        g_patchToReport = !g_patchText.empty();
    }
    return loaded;
}

void __real__ZN9SynthBase13loadInitPatchEv(SynthBase* synth);
void __wrap__ZN9SynthBase13loadInitPatchEv(SynthBase* synth)
{
    g_loadingPatch = true;
    __real__ZN9SynthBase13loadInitPatchEv(synth);
    g_loadingPatch = false;
    g_patchName.clear();
    g_patchText.clear();
    g_patchToReport = true;
}
} // extern "C"

// ── What the page writes is not the user's turn ──
// Helm shows the name and value of a control in the box of the patch name while it is turned, and marks the patch
// as changed. The page writes the values of the instrument into the editor: the box keeps the patch name then.
// 2: the page wrote and the editor has not had its turn since; 1: it has; 0: the user's hand is on the editor.
static int g_pageWrote = 0;
static void pageWrites() { g_pageWrote = 2; }
static void userActs() { if (g_pageWrote == 1) g_pageWrote = 0; }
// When the readout of a turn was last written, 0 without one. Helm takes it away two seconds later with a timer,
// which does not run in this build: the turn of the editor does it.
static juce::int64 g_readoutAt = 0;
static const juce::int64 READOUT_STAYS_MS = 2000;
static void endReadout();

extern "C" {
void __real__ZN13FullInterface14setToolTipTextEN4juce6StringES1_(void* gui, juce::String parameter, juce::String value);
void __wrap__ZN13FullInterface14setToolTipTextEN4juce6StringES1_(void* gui, juce::String parameter, juce::String value)
{
    if (g_pageWrote != 0) return;
    g_readoutAt = juce::Time::currentTimeMillis();
    __real__ZN13FullInterface14setToolTipTextEN4juce6StringES1_(gui, parameter, value);
}

void __real__ZN13PatchSelector11setModifiedEb(void* selector, bool modified);
static bool g_markedChanged = false;
void __wrap__ZN13PatchSelector11setModifiedEb(void* selector, bool modified)
{
    if (modified && g_pageWrote != 0) return;
    g_markedChanged = modified;
    __real__ZN13PatchSelector11setModifiedEb(selector, modified);
}
} // extern "C"

// ParamForwarder: catches JUCE param changes and sends to JS
class ParamForwarder : public juce::AudioProcessorParameter::Listener
{
public:
    void parameterValueChanged(int parameterIndex, float newValue) override
    {
        // Helm sets its switches once more after the load: those are values of the patch too
        if (g_loadingPatch || g_patchToReport) return;
        EM_ASM({
            if (typeof window !== 'undefined' && window._helmUIParamCallback)
                window._helmUIParamCallback($0, $1);
        }, parameterIndex, (double)newValue);
    }
    void parameterGestureChanged(int, bool) override {}
};

static ParamForwarder* g_paramForwarder = nullptr;

// MidiForwarder: the notes of the drawn keyboard go to JS
class MidiForwarder : public juce::MidiKeyboardStateListener
{
public:
    void handleNoteOn(juce::MidiKeyboardState*, int, int note, float velocity) override
    {
        EM_ASM({
            if (typeof window !== 'undefined' && window._helmUIMidiCallback)
                window._helmUIMidiCallback('noteOn', $0, $1);
        }, note, (int)(velocity * 127.0f));
    }
    void handleNoteOff(juce::MidiKeyboardState*, int, int note, float) override
    {
        EM_ASM({
            if (typeof window !== 'undefined' && window._helmUIMidiCallback)
                window._helmUIMidiCallback('noteOff', $0, 0);
        }, note);
    }
};

static MidiForwarder g_midiForwarder;

// ── Modulations ──
// A connection is "source>destination" with an amount; 0 is no connection. What the user sets in the editor (a source
// button, then a knob; the menus "Clear Modulation" and "Disconnect") goes to the page; the page hands the editor the
// whole set the instrument holds. A patch picked in Helm's own browser is not the user's setting and is not reported.
static std::map<std::string, double> g_modsToReport;
static bool g_modsToShow = false;

extern "C" {
void __real__ZN9SynthBase22changeModulationAmountERKNSt3__212basic_stringIcNS0_11char_traitsIcEENS0_9allocatorIcEEEES8_d(
    SynthBase*, const std::string&, const std::string&, mopo::mopo_float);
void __real__ZN9SynthBase20disconnectModulationEPN4mopo20ModulationConnectionE(SynthBase*, mopo::ModulationConnection*);

// OpenGLModulationManager::setModulationAmount: a knob turned while a source is picked
void __wrap__ZN9SynthBase22changeModulationAmountERKNSt3__212basic_stringIcNS0_11char_traitsIcEENS0_9allocatorIcEEEES8_d(
    SynthBase* synth, const std::string& source, const std::string& destination, mopo::mopo_float amount)
{
    g_modsToReport[source + ">" + destination] = amount;
    __real__ZN9SynthBase22changeModulationAmountERKNSt3__212basic_stringIcNS0_11char_traitsIcEENS0_9allocatorIcEEEES8_d(
        synth, source, destination, amount);
}

// ModulationButton::disconnectModulation: "Disconnect from ..." in the menu of a source button
void __wrap__ZN9SynthBase20disconnectModulationEPN4mopo20ModulationConnectionE(SynthBase* synth,
                                                                              mopo::ModulationConnection* connection)
{
    g_modsToReport[connection->source + ">" + connection->destination] = 0.0;
    __real__ZN9SynthBase20disconnectModulationEPN4mopo20ModulationConnectionE(synth, connection);
}
} // extern "C"

static void reportModulations()
{
    if (g_patchToReport)
    {
        // The patch brings its own modulations: none of them is an edit
        g_patchToReport = false;
        g_modsToReport.clear();
        EM_ASM({
            if (typeof window !== 'undefined' && window._helmUIPatchCallback)
                window._helmUIPatchCallback(UTF8ToString($0), UTF8ToString($1));
        }, g_patchName.c_str(), g_patchText.c_str());
    }
    if (g_modsToReport.empty()) return;
    std::string lines;
    for (const auto& [name, amount] : g_modsToReport)
        lines += name + "=" + juce::String(amount, 9).toStdString() + "\n";
    g_modsToReport.clear();
    EM_ASM({
        if (typeof window !== 'undefined' && window._helmUIModulationCallback)
            window._helmUIModulationCallback(UTF8ToString($0));
    }, lines.c_str());
}

// The source buttons light up, the meters of the modulated knobs appear and the amounts of the picked source are drawn.
static void showModulations()
{
    g_modsToShow = false;
    if (auto* gui = dynamic_cast<SynthGuiInterface*>(g_editor)) gui->updateFullGui();
    if (g_editor) g_editor->repaint();
}

extern "C" {

static void helm_ui_init_common(float scale)
{
    if (scale < 1.0f) scale = 1.0f;
    if (scale > 4.0f) scale = 4.0f;
    g_scale = scale;

    juce::MessageManager::getInstance();

    g_processor = new UiHelmPlugin();

    // Attach parameter forwarder
    g_paramForwarder = new ParamForwarder();
    auto& params = g_processor->getParameters();
    for (auto* p : params)
        p->addListener(g_paramForwarder);
    g_processor->getKeyboardState()->addListener(&g_midiForwarder);

    // Emit parameter names to JS
    EM_ASM({ window._helmParamIds = []; });
    for (int i = 0; i < params.size(); i++)
    {
        EM_ASM({ window._helmParamIds.push(UTF8ToString($0)); },
               params[i]->getName(128).toRawUTF8());
    }

    // Helm finds its editor through getActiveEditor(), which a bare createEditor() leaves empty.
    g_editor = g_processor->createEditorIfNeeded();
    g_menuEditor = g_editor;
    juce_wasm_dispatch_messages();

    if (g_editor)
    {
        int nativeW = g_editor->getWidth();
        int nativeH = g_editor->getHeight();
        if (nativeW <= 0) nativeW = 992;
        if (nativeH <= 0) nativeH = 734;

        keepDirtyArea(*g_editor);
        g_editor->addToDesktop(0);
        g_editor->setVisible(true);
        juce_wasm_dispatch_messages();

        g_fbWidth  = (int)(nativeW * g_scale);
        g_fbHeight = (int)(nativeH * g_scale);
    }

    g_patchToReport = false; // what Helm loads while it starts is no pick of the user
    g_pageWrote = 0;
    g_readoutAt = 0;
    g_markedChanged = false;
    g_framebuffer = new juce::Image(juce::Image::ARGB, g_fbWidth, g_fbHeight, true);
    EM_ASM({ console.log("[HelmUI WASM] Init: " + $0 + "x" + $1 + " scale=" + $2); },
           g_fbWidth, g_fbHeight, (double)g_scale);
}

EMSCRIPTEN_KEEPALIVE void helm_ui_init() { helm_ui_init_common(1.0f); }
EMSCRIPTEN_KEEPALIVE void helm_ui_init_scaled(float scale) { helm_ui_init_common(scale); }

EMSCRIPTEN_KEEPALIVE
const int* helm_ui_tick()
{
    if (!g_editor || !g_framebuffer) return nullptr;
    juce_wasm_dispatch_messages();
    if (g_pageWrote == 2) g_pageWrote = 1;
    endReadout();
    if (g_sendAgain) sendClickAgain();
    if (g_exported != juce::File()) handOverExport();
    g_processor->applyQueuedChanges();
    reportModulations();
    if (g_modsToShow) showModulations();
    return paintDirty(*g_editor, *g_framebuffer, g_scale);
}

EMSCRIPTEN_KEEPALIVE uint8_t* helm_ui_get_fb()
{
    if (!g_framebuffer) return nullptr;
    juce::Image::BitmapData bmp(*g_framebuffer, juce::Image::BitmapData::readOnly);
    return bmp.data;
}

EMSCRIPTEN_KEEPALIVE int helm_ui_get_width()  { return g_fbWidth; }
EMSCRIPTEN_KEEPALIVE int helm_ui_get_height() { return g_fbHeight; }

// Mouse events
// A pixel of the picture as a place in the editor. Helm opens its menus at the pointer of the desktop.
static juce::Point<float> placeOf(int x, int y)
{
    const juce::Point<float> pos((float)x / g_scale, (float)y / g_scale);
    if (g_editor) juce::Desktop::setMousePosition(g_editor->localPointToGlobal(pos).roundToInt());
    return pos;
}

static juce::ModifierKeys modsFromJS(int mods, bool isDown = false)
{
    int flags = 0;
    if (mods & 1) flags |= juce::ModifierKeys::shiftModifier;
    if (mods & 2) flags |= juce::ModifierKeys::ctrlModifier;
    if (mods & 4) flags |= juce::ModifierKeys::altModifier;
    if (mods & 8) flags |= juce::ModifierKeys::commandModifier;
    // 32: the right button, which opens "Clear Modulation" on a knob and "Disconnect" on a source button
    if (isDown)   flags |= (mods & 32) ? juce::ModifierKeys::rightButtonModifier : juce::ModifierKeys::leftButtonModifier;
    return juce::ModifierKeys(flags);
}

EMSCRIPTEN_KEEPALIVE void helm_ui_on_mouse_down(int x, int y, int mods)
{
    inputCame();
    userActs();
    sendButton({ placeOf(x, y), modsFromJS(mods, true) });
    reportModulations();
}

EMSCRIPTEN_KEEPALIVE void helm_ui_on_mouse_up(int x, int y, int mods)
{
    inputCame();
    userActs();
    sendButton({ placeOf(x, y), modsFromJS(mods, false) });
    reportModulations();
}

EMSCRIPTEN_KEEPALIVE void helm_ui_on_mouse_move(int x, int y, int mods)
{
    inputCame();
    userActs();
    sendMouse({ placeOf(x, y), modsFromJS(mods, (mods & 16) != 0) });
    reportModulations();
}

EMSCRIPTEN_KEEPALIVE void helm_ui_on_mouse_wheel(int x, int y, float dx, float dy)
{
    inputCame();
    userActs();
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
EMSCRIPTEN_KEEPALIVE void helm_ui_set_param(int idx, float val)
{
    inputCame();
    pageWrites();
    if (!g_processor) return;
    auto& params = g_processor->getParameters();
    if (idx >= 0 && idx < params.size())
    {
        params[idx]->setValue(val);
        g_processor->applyQueuedChanges();
    }
}

EMSCRIPTEN_KEEPALIVE float helm_ui_get_param(int idx)
{
    if (!g_processor) return 0.0f;
    auto& params = g_processor->getParameters();
    if (idx >= 0 && idx < params.size())
        return params[idx]->getValue();
    return 0.0f;
}

EMSCRIPTEN_KEEPALIVE int helm_ui_get_param_count()
{
    if (!g_processor) return 0;
    return g_processor->getParameters().size();
}

// The name of the instrument's sound, for the box of the patch name. A patch picked in Helm's own browser has that
// name already and keeps its folder; a sound from the page's own preset list has no folder of Helm's.
EMSCRIPTEN_KEEPALIVE void helm_ui_set_patch_name(const char* name)
{
    inputCame();
    pageWrites();
    if (!g_processor) return;
    const juce::String wanted = juce::String::fromUTF8(name);
    if (g_processor->getPatchName() != wanted)
    {
        g_processor->setPatchName(wanted);
        g_processor->setFolderName("");
    }
    // The name shows, unmarked: what the page wrote before is the sound of that name
    if (auto* gui = dynamic_cast<SynthGuiInterface*>(g_editor)) gui->notifyFresh();
    if (g_editor) g_editor->repaint();
}

static GlobalToolTip* readout(juce::Component* within)
{
    for (auto* child : within->getChildren())
    {
        if (auto* found = dynamic_cast<GlobalToolTip*>(child)) return found;
        if (auto* found = readout(child)) return found;
    }
    return nullptr;
}
static bool readoutShown(juce::Component* within)
{
    auto* box = readout(within);
    return box && box->isVisible();
}
static void endReadout()
{
    if (g_readoutAt == 0 || juce::Time::currentTimeMillis() - g_readoutAt <= READOUT_STAYS_MS) return;
    g_readoutAt = 0;
    if (auto* box = g_editor ? readout(g_editor) : nullptr) box->setVisible(false);
}

// What the box of the patch name shows, for the page's tests: "readout" while the name and value of a control
// cover it, else the folder and the name as Helm draws them, "*" before the name of a changed patch.
EMSCRIPTEN_KEEPALIVE const char* helm_ui_get_name_box()
{
    static std::string box;
    box.clear();
    if (!g_processor || !g_editor) return box.c_str();
    if (readoutShown(g_editor)) return (box = "readout").c_str();
    const juce::String name = g_processor->getPatchName();
    box = (g_processor->getFolderName() + "/" + (g_markedChanged ? "*" : "") + (name.isEmpty() ? juce::String("init") : name)).toStdString();
    return box.c_str();
}

// The name a modulation source has in Helm's menus ("Disconnect from Mono LFO 1") and in the page's list
EMSCRIPTEN_KEEPALIVE const char* helm_ui_source_name(const char* source)
{
    static std::string name;
    name = mopo::modulationSourceName(source);
    return name.c_str();
}

// The whole set of modulations the instrument holds: "source>destination=amount" lines. Every other connection of the
// editor goes away. Names Helm does not have are passed over.
EMSCRIPTEN_KEEPALIVE void helm_ui_set_modulations(const char* text)
{
    inputCame();
    pageWrites();
    if (!g_processor) return;
    const auto sources = g_processor->getEngine()->getModulationSources();
    const auto destinations = g_processor->getEngine()->getMonoModulations();
    std::map<std::pair<std::string, std::string>, double> wanted;
    for (const auto& line : juce::StringArray::fromLines(text))
    {
        const auto source = line.upToFirstOccurrenceOf(">", false, false).toStdString();
        const auto destination = line.fromFirstOccurrenceOf(">", false, false).upToFirstOccurrenceOf("=", false, false).toStdString();
        const double amount = line.fromFirstOccurrenceOf("=", false, false).getDoubleValue();
        if (amount != 0.0 && sources.count(source) && destinations.count(destination)) wanted[{ source, destination }] = amount;
    }

    bool changed = false;
    for (auto* connection : g_processor->getModulationConnections()) // a copy: disconnecting takes it out of the set
    {
        const auto held = wanted.find({ connection->source, connection->destination });
        if (held == wanted.end())
            __real__ZN9SynthBase20disconnectModulationEPN4mopo20ModulationConnectionE(g_processor, connection);
        else if (connection->amount.value() != held->second)
            __real__ZN9SynthBase22changeModulationAmountERKNSt3__212basic_stringIcNS0_11char_traitsIcEENS0_9allocatorIcEEEES8_d(
                g_processor, held->first.first, held->first.second, held->second);
        else { wanted.erase(held); continue; }
        if (held != wanted.end()) wanted.erase(held);
        changed = true;
    }
    for (const auto& [names, amount] : wanted)
    {
        __real__ZN9SynthBase22changeModulationAmountERKNSt3__212basic_stringIcNS0_11char_traitsIcEENS0_9allocatorIcEEEES8_d(
            g_processor, names.first, names.second, amount);
        changed = true;
    }
    if (!changed) return;
    g_processor->applyQueuedChanges();
    g_modsToShow = true;
}

// The modulations the editor holds, in the lines helm_ui_set_modulations takes, sorted
EMSCRIPTEN_KEEPALIVE const char* helm_ui_get_modulations()
{
    static std::string lines;
    lines.clear();
    if (!g_processor) return lines.c_str();
    std::map<std::string, double> held;
    for (auto* connection : g_processor->getModulationConnections())
        held[connection->source + ">" + connection->destination] = connection->amount.value();
    for (const auto& [name, amount] : held)
        lines += name + "=" + juce::String(amount, 9).toStdString() + "\n";
    return lines.c_str();
}

// Programs
EMSCRIPTEN_KEEPALIVE int helm_ui_get_program() { return g_processor ? g_processor->getCurrentProgram() : 0; }
EMSCRIPTEN_KEEPALIVE void helm_ui_set_program(int p) {
    inputCame();
    if (g_processor) {
        g_processor->setCurrentProgram(p);
        // Force editor repaint after preset change
        if (g_editor) g_editor->repaint();
    }
}
EMSCRIPTEN_KEEPALIVE int helm_ui_get_program_count() { return g_processor ? g_processor->getNumPrograms() : 0; }

static char g_program_name_buf[256];
EMSCRIPTEN_KEEPALIVE const char* helm_ui_get_program_name(int p) {
    if (!g_processor) return "";
    juce::String name = g_processor->getProgramName(p);
    strncpy(g_program_name_buf, name.toRawUTF8(), 255);
    g_program_name_buf[255] = 0;
    return g_program_name_buf;
}

// The bank file the user picked after _helmUIImportCallback; no bytes: the user picked none.
EMSCRIPTEN_KEEPALIVE void helm_ui_take_bank(const uint8_t* bytes, int length)
{
    inputCame();
    if (!g_questionOpen) return;
    const juce::File file(IMPORTED_BANK);
    file.getParentDirectory().createDirectory();
    answered(length > 0 && file.replaceWithData(bytes, (size_t)length) ? 1 : 0);
}

EMSCRIPTEN_KEEPALIVE void helm_ui_shutdown()
{
    if (g_processor && g_paramForwarder) {
        auto& params = g_processor->getParameters();
        for (auto* p : params)
            p->removeListener(g_paramForwarder);
    }
    if (g_processor) g_processor->getKeyboardState()->removeListener(&g_midiForwarder);
    delete g_paramForwarder; g_paramForwarder = nullptr;
    delete g_editor; g_editor = nullptr;
    delete g_processor; g_processor = nullptr;
    delete g_framebuffer; g_framebuffer = nullptr;
}

} // extern "C"
