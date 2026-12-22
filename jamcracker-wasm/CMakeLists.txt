cmake_minimum_required(VERSION 3.13)
project(JamCracker C)

# Without a build type the sources compile at -O0: the -O flag below reaches only the link step.
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
# One software Paula for every replayer (never a local copy).
set(PAULA_RUNTIME_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../tools/asm68k-to-c/runtime")

set(CMAKE_C_STANDARD 11)

add_executable(JamCracker src/jc_harness.c ${PAULA_RUNTIME_DIR}/paula_soft.c)
target_include_directories(JamCracker PRIVATE src ${PAULA_RUNTIME_DIR})

# Emscripten settings
if(EMSCRIPTEN)
  set_target_properties(JamCracker PROPERTIES
    OUTPUT_NAME "JamCracker"
    SUFFIX ".js"
  )
  target_link_options(JamCracker PRIVATE
    "SHELL:-s WASM=1"
    "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
    "SHELL:-s EXPORT_NAME='createJamCracker'"
    "SHELL:-s EXPORTED_FUNCTIONS=['_jc_init','_jc_render','_jc_stop','_jc_get_song_pos','_jc_get_row','_jc_get_speed','_jc_get_tick','_jc_get_song_length','_jc_get_num_patterns','_jc_get_num_instruments','_jc_get_sample_rate','_jc_get_pattern_rows','_jc_get_pattern_cell','_jc_set_pattern_cell','_jc_get_song_entry','_jc_note_on','_jc_note_off','_jc_render_preview','_jc_save','_jc_save_ptr','_jc_save_free','_jc_set_channel_gain','_jc_get_note_start_counts','_malloc','_free']"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','HEAPU8','HEAPF32']"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=4194304"
    "SHELL:-s STACK_SIZE=65536"
    -O2
  )
endif()
