cmake_minimum_required(VERSION 3.13)
project(Tulle LANGUAGES C)

set(CMAKE_C_STANDARD 99)

add_executable(Tulle src/tulle_synth.c upstream/sample.c upstream/dsp/fx.c upstream/dsp/efx.c)

# upstream/tulle.h, sample.c, samples.h: LOOM-8's tulle grain engine and factory sample bank (MPL-2.0, Charles Vestal), see upstream/SOURCE.txt and upstream/LICENSE.
# upstream/dsp/fx.c, efx.c: LOOM-8's send effects (FX I delay, FX II lush S reverb); src/fastmath.h maps their fm_* to libm.
# braids_shim.h: the FM-1 note shim shared with braids-wasm.
target_include_directories(Tulle PRIVATE src upstream upstream/dsp ${CMAKE_SOURCE_DIR}/../braids-wasm/src)

# Output to public/tulle/
set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/tulle")
set_target_properties(Tulle PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "Tulle"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_tulle_create"
  "_tulle_destroy"
  "_tulle_process"
  "_tulle_note_on"
  "_tulle_note_off"
  "_tulle_all_notes_off"
  "_tulle_set_param"
  "_tulle_get_param"
  "_tulle_get_num_params"
  "_tulle_get_num_samples"
  "_tulle_get_sample_name"
  "_tulle_get_sample_length"
  "_tulle_get_active_grains"
  "_tulle_get_active_voices"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(Tulle PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createTulle"
  "SHELL:-s EXPORTED_FUNCTIONS=[${EXPORTED_FUNCS_STR}]"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[ccall,cwrap,HEAPF32,wasmMemory,UTF8ToString]"
  "SHELL:-s FILESYSTEM=0"
  "SHELL:-s ALLOW_MEMORY_GROWTH=1"
  "SHELL:-s INITIAL_MEMORY=4194304"
  "SHELL:-s ENVIRONMENT=web,worker"
  "SHELL:-s SINGLE_FILE=0"
  "SHELL:-s WASM=1"
)

target_compile_definitions(Tulle PRIVATE PLAT_HOST PLAT_WEB)
target_compile_options(Tulle PRIVATE -O2 -Wno-unused-const-variable -Wno-unused-function)
