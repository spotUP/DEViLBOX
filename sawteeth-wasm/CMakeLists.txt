cmake_minimum_required(VERSION 3.13)
project(Sawteeth C)

# Without a build type the sources compile at -O0: the -O flag below reaches only the link step.
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

set(CMAKE_C_STANDARD 11)

add_executable(Sawteeth src/sawteeth.c)
target_include_directories(Sawteeth PRIVATE src)
target_link_libraries(Sawteeth m)

if(EMSCRIPTEN)
  set_target_properties(Sawteeth PROPERTIES
    OUTPUT_NAME "Sawteeth"
    SUFFIX ".js"
  )
  target_link_options(Sawteeth PRIVATE
    "SHELL:-s WASM=1"
    "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
    "SHELL:-s EXPORT_NAME='createSawteeth'"
    "SHELL:-s EXPORTED_FUNCTIONS=['_sawteeth_init','_sawteeth_stop','_sawteeth_render','_sawteeth_get_tick','_sawteeth_set_sample_rate','_sawteeth_get_num_channels','_sawteeth_set_channel_gain','_sawteeth_set_channel_tap','_sawteeth_get_num_instruments','_sawteeth_get_param','_sawteeth_set_param','_sawteeth_get_amp_points','_sawteeth_get_filter_points','_sawteeth_get_amp_env','_sawteeth_get_filter_env','_sawteeth_set_amp_env','_sawteeth_set_filter_env','_sawteeth_get_step_count','_sawteeth_get_steps','_sawteeth_set_step','_sawteeth_preview_create','_sawteeth_preview_free','_sawteeth_preview_note_on','_sawteeth_preview_note_off','_sawteeth_preview_resync','_sawteeth_preview_render','_sawteeth_preview_render_voice','_malloc','_free']"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','HEAPU8','HEAPF32']"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=4194304"
    "SHELL:-s STACK_SIZE=65536"
    -O2
  )
endif()
