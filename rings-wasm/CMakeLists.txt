cmake_minimum_required(VERSION 3.13)
project(Rings LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 11)

file(GLOB RINGS_UPSTREAM_SOURCES
  upstream/rings/dsp/*.cc
  upstream/rings/resources.cc
  upstream/stmlib/dsp/*.cc
  upstream/stmlib/utils/*.cc
)
add_executable(Rings src/rings_synth.cc ${RINGS_UPSTREAM_SOURCES})
# TEST: upstream drivers/debug_pin.h compiles to no-ops, as in the upstream desktop test build
target_compile_definitions(Rings PRIVATE TEST)
# Force <cstdio> as Plaits does; upstream stays unmodified.

# upstream/: Mutable Instruments Rings + stmlib (MIT, Emilie Gillet), see upstream/SOURCE.txt and upstream/LICENSE
target_include_directories(Rings PRIVATE src upstream)

# Output to public/rings/
set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/rings")
set_target_properties(Rings PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "Rings"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_rings_create"
  "_rings_destroy"
  "_rings_process"
  "_rings_note_on"
  "_rings_note_off"
  "_rings_all_notes_off"
  "_rings_set_param"
  "_rings_get_param"
  "_rings_get_num_params"
  "_rings_get_num_engines"
  "_rings_get_active_engine"
  "_rings_get_active_voices"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(Rings PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createRings"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,wasmMemory]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=4194304"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_options(Rings PRIVATE -O2 -include cstdio -Wno-unused-const-variable -Wno-unused-function -Wno-unused-variable -Wno-unused-private-field)
