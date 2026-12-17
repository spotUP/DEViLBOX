cmake_minimum_required(VERSION 3.13)
project(Elements LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 11)

file(GLOB ELEMENTS_UPSTREAM_SOURCES
  upstream/elements/dsp/*.cc
  upstream/elements/resources.cc
  upstream/stmlib/dsp/*.cc
  upstream/stmlib/utils/*.cc
)
add_executable(Elements src/elements_synth.cc ${ELEMENTS_UPSTREAM_SOURCES})
# TEST: upstream drivers/debug_pin.h compiles to no-ops, as in the upstream desktop test build
target_compile_definitions(Elements PRIVATE TEST)
# Force <cstdio> as Plaits does; upstream stays unmodified.

# upstream/: Mutable Instruments Elements + stmlib (MIT, Emilie Gillet), see upstream/SOURCE.txt and upstream/LICENSE
target_include_directories(Elements PRIVATE src upstream)

# Output to public/elements/
set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/elements")
set_target_properties(Elements PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "Elements"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_elements_create"
  "_elements_destroy"
  "_elements_process"
  "_elements_note_on"
  "_elements_note_off"
  "_elements_all_notes_off"
  "_elements_get_led"
  "_elements_set_param"
  "_elements_get_param"
  "_elements_get_num_params"
  "_elements_get_num_engines"
  "_elements_get_active_engine"
  "_elements_get_active_voices"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(Elements PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createElements"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,wasmMemory]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=4194304"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_options(Elements PRIVATE -O2 -include cstdio -Wno-unused-const-variable -Wno-unused-function -Wno-unused-variable -Wno-unused-private-field)
