cmake_minimum_required(VERSION 3.13)
project(Monk LANGUAGES C)

# Host level + spectrum test (native, not emscripten): cc -O2 -Iupstream/dsp test/monk_host_test.c src/monk_shim.c upstream/dsp/*.c -lm

set(CMAKE_C_STANDARD 99)

add_executable(Monk
  src/monk_shim.c
  upstream/dsp/synth.c
  upstream/dsp/voice.c
  upstream/dsp/delay.c
)

# upstream/: JonET/monksynth dsp/ (MIT, Jonathan Taylor), see upstream/SOURCE.txt
target_include_directories(Monk PRIVATE src upstream/dsp)

# Output to public/monk/
set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/monk")
set_target_properties(Monk PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "Monk"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_monk_create"
  "_monk_destroy"
  "_monk_process"
  "_monk_note_on"
  "_monk_note_off"
  "_monk_all_notes_off"
  "_monk_set_param"
  "_monk_get_param"
  "_monk_get_num_params"
  "_monk_get_vowel"
  "_monk_get_pitch"
  "_monk_is_active"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(Monk PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createMonk"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,wasmMemory,UTF8ToString]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=16777216"
  "SHELL:-s STACK_SIZE=262144"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_options(Monk PRIVATE -O2 -ffp-contract=off -Wno-unused-const-variable -Wno-unused-function)
