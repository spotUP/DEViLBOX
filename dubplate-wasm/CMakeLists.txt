cmake_minimum_required(VERSION 3.13)
project(Dubplate LANGUAGES C)

set(CMAKE_C_STANDARD 99)

# one translation unit: src/dubplate_shim.c includes upstream/amb.c (DUBPLATE, GPL-3.0-only, see upstream/SOURCE.txt)
add_executable(Dubplate src/dubplate_shim.c)

target_include_directories(Dubplate PRIVATE src upstream)
# EN_HOST: the engine's host build; -ffp-contract=off and gnu99 as upstream's build.sh
target_compile_definitions(Dubplate PRIVATE EN_HOST)

set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/dubplate")
set_target_properties(Dubplate PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "Dubplate"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_dubplate_all_notes_off"
  "_dubplate_create"
  "_dubplate_destroy"
  "_dubplate_get_param"
  "_dubplate_note_off"
  "_dubplate_note_on"
  "_dubplate_num_params"
  "_dubplate_num_pieces"
  "_dubplate_num_styles"
  "_dubplate_param_default"
  "_dubplate_param_max"
  "_dubplate_param_min"
  "_dubplate_param_name"
  "_dubplate_param_text"
  "_dubplate_piece_name"
  "_dubplate_piece_param"
  "_dubplate_piece_pool"
  "_dubplate_process"
  "_dubplate_set_param"
  "_dubplate_set_pool"
  "_dubplate_style_name"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(Dubplate PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createDubplate"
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

target_compile_options(Dubplate PRIVATE -O2 -ffp-contract=off -std=gnu99 -Wno-unused-const-variable -Wno-unused-function -Wno-unused-variable -Wno-unused-but-set-variable)
