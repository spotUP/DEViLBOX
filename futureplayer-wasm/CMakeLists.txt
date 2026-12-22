cmake_minimum_required(VERSION 3.13)
project(FuturePlayer C)

# Without a build type the sources compile at -O0: the -O flag below reaches only the link step.
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
# One software Paula for every replayer (never a local copy).
set(PAULA_RUNTIME_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../tools/asm68k-to-c/runtime")

set(CMAKE_C_STANDARD 11)

add_executable(FuturePlayer src/fp_harness.c src/FuturePlayer.c ${PAULA_RUNTIME_DIR}/paula_soft.c)
target_include_directories(FuturePlayer PRIVATE src ${PAULA_RUNTIME_DIR})

# Emscripten settings
if(EMSCRIPTEN)
  set_target_properties(FuturePlayer PROPERTIES
    OUTPUT_NAME "FuturePlayer"
    SUFFIX ".js"
  )
  target_link_options(FuturePlayer PRIVATE
    "SHELL:-s WASM=1"
    "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
    "SHELL:-s EXPORT_NAME='createFuturePlayer'"
    "SHELL:-s EXPORTED_FUNCTIONS=['_fp_wasm_init','_fp_wasm_render','_fp_wasm_stop','_fp_wasm_get_channel_levels','_fp_wasm_get_note_start_counts','_fp_wasm_set_channel_gain','_fp_wasm_get_sample_rate','_fp_wasm_get_num_subsongs','_fp_wasm_get_ticks_played','_fp_wasm_get_tick_marks','_fp_wasm_get_tick_speed','_fp_wasm_set_subsong','_fp_wasm_note_on','_fp_wasm_note_off','_fp_wasm_render_preview','_fp_wasm_preview_active','_fp_wasm_get_instrument_info','_fp_wasm_get_voice_length','_fp_wasm_get_cell','_fp_wasm_set_cell','_fp_wasm_get_module_size','_fp_wasm_read_byte','_fp_wasm_write_byte','_fp_wasm_write_bytes','_malloc','_free']"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','HEAPU8','HEAPF32']"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=4194304"
    "SHELL:-s STACK_SIZE=65536"
    -O2
  )
endif()
