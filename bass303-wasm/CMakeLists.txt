cmake_minimum_required(VERSION 3.13)
project(Bass303 LANGUAGES C)

set(CMAKE_C_STANDARD 99)

add_executable(Bass303 src/bass303_synth.c upstream/bass303.c)

# upstream/bass303.{c,h}: LOOM-8's acid engine (GPL-3.0-only, Charles Vestal; Open303 by Robin Schmidt), see upstream/SOURCE.txt.
# src/fastmath.h maps its fm_* to libm.
target_include_directories(Bass303 PRIVATE src upstream)

# Output to public/bass303/
set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/bass303")
set_target_properties(Bass303 PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "Bass303"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_bass303_create"
  "_bass303_destroy"
  "_bass303_synth_process"
  "_bass303_synth_note_on"
  "_bass303_synth_note_off"
  "_bass303_synth_all_notes_off"
  "_bass303_synth_set_param"
  "_bass303_synth_set_pitch"
  "_bass303_synth_get_param"
  "_bass303_synth_get_num_params"
  "_bass303_synth_get_active_voices"
  "_bass303_synth_get_retrigger_count"
  "_bass303_synth_get_gate"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(Bass303 PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createBass303"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,wasmMemory]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=4194304"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_options(Bass303 PRIVATE -O2 -Wno-unused-const-variable -Wno-unused-function)
