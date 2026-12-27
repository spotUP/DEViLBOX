cmake_minimum_required(VERSION 3.13)
project(D50 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_executable(D50 src/d50_shim.cpp)

# upstream/: the PicoFaceD5 engine headers (GPL-3.0-or-later), see upstream/README.md. src/d5_pcm_table.h is generated and committed.
target_include_directories(D50 PRIVATE src upstream)

set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/d50")
set_target_properties(D50 PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "D50"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_d50_create"
  "_d50_destroy"
  "_d50_process"
  "_d50_load_roms"
  "_d50_has_roms"
  "_d50_load_patch"
  "_d50_set_byte"
  "_d50_get_byte"
  "_d50_note_on"
  "_d50_note_off"
  "_d50_note_level"
  "_d50_all_notes_off"
  "_d50_set_sustain"
  "_d50_set_bend"
  "_d50_set_tune"
  "_d50_set_mod_wheel"
  "_d50_set_aftertouch"
  "_d50_voices"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(D50 PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createD50"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,HEAPU8,wasmMemory]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=16777216"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_options(D50 PRIVATE -O2 -Wno-unused-const-variable -Wno-unused-function)
