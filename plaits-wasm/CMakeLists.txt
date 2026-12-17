cmake_minimum_required(VERSION 3.13)
project(Plaits LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 11)

file(GLOB PLAITS_UPSTREAM_SOURCES
  upstream/plaits/dsp/*.cc
  upstream/plaits/dsp/*/*.cc
  upstream/plaits/resources.cc
  upstream/stmlib/dsp/*.cc
  upstream/stmlib/utils/*.cc
)
add_executable(Plaits src/plaits_synth.cc ${PLAITS_UPSTREAM_SOURCES})
# TEST: user_data.h serves factory data only (no STM32 flash), as in the upstream desktop test build
target_compile_definitions(Plaits PRIVATE TEST)
# Upstream user_data.h calls printf under TEST without including <cstdio>; force the include, upstream stays unmodified.

# upstream/: Mutable Instruments Plaits + stmlib (MIT, Emilie Gillet), see upstream/SOURCE.txt and upstream/LICENSE
target_include_directories(Plaits PRIVATE src upstream)

# Output to public/plaits/
set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/plaits")
set_target_properties(Plaits PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "Plaits"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_plaits_create"
  "_plaits_destroy"
  "_plaits_process"
  "_plaits_note_on"
  "_plaits_note_off"
  "_plaits_all_notes_off"
  "_plaits_set_param"
  "_plaits_get_param"
  "_plaits_get_num_params"
  "_plaits_get_num_engines"
  "_plaits_get_active_engine"
  "_plaits_get_active_voices"
  "_plaits_set_speech_frames"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(Plaits PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createPlaits"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,wasmMemory]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=4194304"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_options(Plaits PRIVATE -O2 -include cstdio -Wno-unused-const-variable -Wno-unused-function -Wno-unused-variable -Wno-unused-private-field)
