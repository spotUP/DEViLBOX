cmake_minimum_required(VERSION 3.13)
project(Chordism LANGUAGES C)

set(CMAKE_C_STANDARD 99)

add_executable(Chordism
  src/chordism_shim.c
  upstream/dsp/chd.c
)

# upstream/: fm1-chordism (MPL-2.0, Charles Vestal) + fm1-base fastmath.h (MPL-2.0), see upstream/README.md
target_include_directories(Chordism PRIVATE src upstream/dsp upstream/base/include)
# PLAT_HOST: the engine's host build (no plat_* calls, no .pool / .app_ram sections, no second core);
# -ffp-contract=off as upstream's host build, so samples match the device
target_compile_definitions(Chordism PRIVATE PLAT_HOST)

# Output to public/chordism/
set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/chordism")
set_target_properties(Chordism PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "Chordism"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_chordism_create"
  "_chordism_destroy"
  "_chordism_process"
  "_chordism_note_on"
  "_chordism_note_off"
  "_chordism_pressure"
  "_chordism_all_notes_off"
  "_chordism_set_param"
  "_chordism_get_param"
  "_chordism_get_num_params"
  "_chordism_param_name"
  "_chordism_param_min"
  "_chordism_param_max"
  "_chordism_param_default"
  "_chordism_get_num_presets"
  "_chordism_preset_name"
  "_chordism_load_preset"
  "_chordism_sounding"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(Chordism PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createChordism"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,wasmMemory,UTF8ToString]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=8388608"
  "SHELL:-s STACK_SIZE=262144"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_options(Chordism PRIVATE -O2 -ffp-contract=off -Wno-unused-const-variable -Wno-unused-function)
