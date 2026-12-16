cmake_minimum_required(VERSION 3.13)
project(Braids LANGUAGES C CXX)

set(CMAKE_C_STANDARD 99)
set(CMAKE_CXX_STANDARD 11)

add_executable(Braids
  src/braids_synth.c
  src/braids_macro.cc
  upstream/braids/macro_oscillator.cc
  upstream/braids/analog_oscillator.cc
  upstream/braids/digital_oscillator.cc
  upstream/braids/resources.cc
  upstream/braids/quantizer.cc
  upstream/stmlib/utils/random.cc
)

# upstream/: Mutable Instruments Braids + stmlib (MIT, Emilie Gillet), see upstream/SOURCE.txt and upstream/LICENSE
target_include_directories(Braids PRIVATE src upstream)

# Output to public/braids/
set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/braids")
set_target_properties(Braids PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "Braids"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_braids_create"
  "_braids_destroy"
  "_braids_process"
  "_braids_note_on"
  "_braids_note_off"
  "_braids_all_notes_off"
  "_braids_set_param"
  "_braids_get_param"
  "_braids_get_num_params"
  "_braids_get_num_models"
  "_braids_get_active_voices"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(Braids PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createBraids"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,wasmMemory]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=4194304"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_options(Braids PRIVATE -O2 -Wno-unused-const-variable -Wno-unused-function)
