cmake_minimum_required(VERSION 3.13)
project(Fm1Dub LANGUAGES C)

set(CMAKE_C_STANDARD 99)

# one translation unit: src/fm1dub_shim.c includes upstream/amb.c (DUB-1, GPL-3.0-only, see upstream/SOURCE.txt)
add_executable(Fm1Dub src/fm1dub_shim.c)

target_include_directories(Fm1Dub PRIVATE src upstream)
# EN_HOST: the engine's host build; -ffp-contract=off and gnu99 as upstream's build.sh
target_compile_definitions(Fm1Dub PRIVATE EN_HOST)

set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/fm1dub")
set_target_properties(Fm1Dub PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "Fm1Dub"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_fm1dub_all_notes_off"
  "_fm1dub_command"
  "_fm1dub_create"
  "_fm1dub_destroy"
  "_fm1dub_duck"
  "_fm1dub_gen_arg"
  "_fm1dub_gen_count"
  "_fm1dub_gen_kind"
  "_fm1dub_gen_note"
  "_fm1dub_gen_samples"
  "_fm1dub_gen_start"
  "_fm1dub_gen_step"
  "_fm1dub_gen_time"
  "_fm1dub_gen_vel"
  "_fm1dub_get_param"
  "_fm1dub_hits"
  "_fm1dub_note_off"
  "_fm1dub_note_on"
  "_fm1dub_num_params"
  "_fm1dub_num_pieces"
  "_fm1dub_param_default"
  "_fm1dub_param_index"
  "_fm1dub_param_max"
  "_fm1dub_param_min"
  "_fm1dub_param_name"
  "_fm1dub_param_text"
  "_fm1dub_piece_name"
  "_fm1dub_piece_param"
  "_fm1dub_piece_pool"
  "_fm1dub_playing"
  "_fm1dub_process"
  "_fm1dub_set_param"
  "_fm1dub_set_pool"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(Fm1Dub PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createFm1Dub"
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

target_compile_options(Fm1Dub PRIVATE -O2 -ffp-contract=off -std=gnu99 -Wno-unused-const-variable -Wno-unused-function -Wno-unused-variable -Wno-unused-but-set-variable)
