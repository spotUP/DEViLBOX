cmake_minimum_required(VERSION 3.13)
project(Fm1Amb LANGUAGES C)

set(CMAKE_C_STANDARD 99)

# one translation unit: src/fm1amb_shim.c includes upstream/amb.c (AMB-1, MPL-2.0, see upstream/SOURCE.txt)
# and ../fm1-common/fm1_resample.h (the resampler shared by the FM-1 shims)
add_executable(Fm1Amb src/fm1amb_shim.c)

target_include_directories(Fm1Amb PRIVATE src upstream ../fm1-common)
# EN_HOST: the engine's host build; -ffp-contract=off and gnu99 as upstream's build.sh
target_compile_definitions(Fm1Amb PRIVATE EN_HOST)

set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/fm1amb")
set_target_properties(Fm1Amb PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "Fm1Amb"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_fm1amb_create"
  "_fm1amb_destroy"
  "_fm1amb_drum_pat"
  "_fm1amb_drum_steps"
  "_fm1amb_freeze"
  "_fm1amb_get_param"
  "_fm1amb_loop_len"
  "_fm1amb_next"
  "_fm1amb_note_off"
  "_fm1amb_note_on"
  "_fm1amb_num_params"
  "_fm1amb_num_pieces"
  "_fm1amb_panic"
  "_fm1amb_param_default"
  "_fm1amb_param_index"
  "_fm1amb_param_max"
  "_fm1amb_param_min"
  "_fm1amb_param_name"
  "_fm1amb_param_text"
  "_fm1amb_piece_name"
  "_fm1amb_piece_param"
  "_fm1amb_play"
  "_fm1amb_process"
  "_fm1amb_regrow"
  "_fm1amb_seed"
  "_fm1amb_set_param"
  "_fm1amb_state"
  "_fm1amb_state_len"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(Fm1Amb PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createFm1Amb"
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

target_compile_options(Fm1Amb PRIVATE -O2 -ffp-contract=off -std=gnu99 -Wno-unused-const-variable -Wno-unused-function -Wno-unused-variable -Wno-unused-but-set-variable)
