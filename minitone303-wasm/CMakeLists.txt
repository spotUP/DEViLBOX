cmake_minimum_required(VERSION 3.13)
project(MiniTone303 LANGUAGES C)


add_executable(MiniTone303 src/minitone303_shim.c)

# upstream/eng_tb303.c + dsp.c: Mini-Tone open firmware (GPL-3.0-only), included by the shim, see upstream/SOURCE.txt.
target_include_directories(MiniTone303 PRIVATE src upstream)

set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/minitone303")
set_target_properties(MiniTone303 PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "MiniTone303"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_minitone303_create"
  "_minitone303_destroy"
  "_minitone303_process"
  "_minitone303_note_on"
  "_minitone303_note_off"
  "_minitone303_all_notes_off"
  "_minitone303_set_param"
  "_minitone303_set_pitch"
  "_minitone303_get_param"
  "_minitone303_get_num_params"
  "_minitone303_get_active_voices"
  "_minitone303_get_tele"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(MiniTone303 PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createMiniTone303"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,wasmMemory]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=16777216"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_options(MiniTone303 PRIVATE -O2 -Wno-unused-const-variable -Wno-unused-function)
