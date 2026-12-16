cmake_minimum_required(VERSION 3.13)
project(DfdAcid LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)

add_executable(DfdAcid src/dfd_acid_shim.cpp)

# upstream/dfd_acid.h: DFD ACID ENGINE by drophlex (GPL-3.0), header-only, see upstream/SOURCE.txt.
target_include_directories(DfdAcid PRIVATE src upstream)

set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/dfd-acid")
set_target_properties(DfdAcid PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "DfdAcid"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_dfd_acid_create"
  "_dfd_acid_destroy"
  "_dfd_acid_process"
  "_dfd_acid_note_on"
  "_dfd_acid_note_off"
  "_dfd_acid_all_notes_off"
  "_dfd_acid_set_param"
  "_dfd_acid_set_pitch"
  "_dfd_acid_get_param"
  "_dfd_acid_get_num_params"
  "_dfd_acid_get_active_voices"
  "_dfd_acid_get_tele"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(DfdAcid PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createDfdAcid"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,wasmMemory]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=16777216"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_options(DfdAcid PRIVATE -O2 -fno-exceptions -fno-rtti -Wno-unused-const-variable -Wno-unused-function)
