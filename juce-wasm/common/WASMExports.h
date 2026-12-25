/**
 * WASMExports.h - Macros for exporting synth classes to JavaScript
 * Provides Emscripten bindings for AudioWorklet communication
 */
#pragma once

#ifdef __EMSCRIPTEN__
#include <emscripten/bind.h>

// Every method is bound through a lambda that takes the synth itself. A member pointer such as
// &ClassName::getParameterName belongs to WASMSynthBase when the synth does not override the method;
// embind does not know that class and leaves the method out of the module without an error.
#define WASM_SYNTH_STANDARD_FUNCTIONS \
            .constructor<>() \
            .function("initialize", +[](S& s, int sampleRate) { return s.initialize(sampleRate); }) \
            .function("isInitialized", +[](const S& s) { return s.isInitialized(); }) \
            .function("getSampleRate", +[](const S& s) { return s.getSampleRate(); }) \
            .function("noteOn", +[](S& s, int note, int velocity) { s.noteOn(note, velocity); }) \
            .function("noteOff", +[](S& s, int note) { s.noteOff(note); }) \
            .function("allNotesOff", +[](S& s) { s.allNotesOff(); }) \
            .function("setParameter", +[](S& s, int id, float value) { s.setParameter(id, value); }) \
            .function("getParameter", +[](const S& s, int id) { return s.getParameter(id); }) \
            .function("controlChange", +[](S& s, int cc, int value) { s.controlChange(cc, value); }) \
            .function("pitchBend", +[](S& s, int value) { s.pitchBend(value); }) \
            .function("programChange", +[](S& s, int program) { s.programChange(program); }) \
            .function("process", &S::processJS)

#define WASM_SYNTH_EXTENDED_FUNCTIONS \
            .function("getParameterCount", +[](const S& s) { return s.getParameterCount(); }) \
            .function("getParameterName", +[](const S& s, int id) { return s.getParameterNameJS(id); }) \
            .function("getParameterMin", +[](const S& s, int id) { return s.getParameterMin(id); }) \
            .function("getParameterMax", +[](const S& s, int id) { return s.getParameterMax(id); }) \
            .function("getParameterDefault", +[](const S& s, int id) { return s.getParameterDefault(id); }) \
            .function("handleCommand", +[](S& s, const std::string& type, emscripten::val data) { return s.handleCommandJS(type, data); }) \
            .function("getFullState", +[](const S& s) { return s.getFullStateJS(); }) \
            .function("loadFullState", +[](S& s, emscripten::val state) { s.loadFullStateJS(state); })

// Macro to export a synth class with standard interface
#define EXPORT_WASM_SYNTH(ClassName) \
    EMSCRIPTEN_BINDINGS(ClassName##_bindings) { \
        using S = ClassName; \
        emscripten::class_<S>(#ClassName) \
            WASM_SYNTH_STANDARD_FUNCTIONS; \
    }

// Macro for synths with SysEx support (like DX7)
#define EXPORT_WASM_SYNTH_WITH_SYSEX(ClassName) \
    EMSCRIPTEN_BINDINGS(ClassName##_bindings) { \
        using S = ClassName; \
        emscripten::class_<S>(#ClassName) \
            WASM_SYNTH_STANDARD_FUNCTIONS \
            .function("loadSysEx", &S::loadSysExJS); \
    }

// Macro for synths using the VSTBridge framework (param metadata + extension commands)
// BindName must be a simple identifier (no colons) for token pasting.
// ClassName can be fully qualified (e.g. devilbox::VitalSynth).
// JSName is the string name exposed to JavaScript.
#define EXPORT_WASM_SYNTH_EXTENDED_EX(BindName, ClassName, JSName) \
    EMSCRIPTEN_BINDINGS(BindName##_bindings) { \
        using S = ClassName; \
        emscripten::class_<S>(JSName) \
            WASM_SYNTH_STANDARD_FUNCTIONS \
            WASM_SYNTH_EXTENDED_FUNCTIONS; \
    }

// Convenience: when ClassName is a simple identifier (no namespace)
#define EXPORT_WASM_SYNTH_EXTENDED(ClassName) EXPORT_WASM_SYNTH_EXTENDED_EX(ClassName, ClassName, #ClassName)

#else
// No-op when not building with Emscripten
#define EXPORT_WASM_SYNTH(ClassName)
#define EXPORT_WASM_SYNTH_WITH_SYSEX(ClassName)
#define EXPORT_WASM_SYNTH_EXTENDED(ClassName)
#define EXPORT_WASM_SYNTH_EXTENDED_EX(BindName, ClassName, JSName)
#endif
