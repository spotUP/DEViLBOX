cmake_minimum_required(VERSION 3.13)
project(Sonix C)

# Without a build type the sources compile at -O0: the -O flag below reaches only the link step.
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

set(CMAKE_C_STANDARD 11)

add_executable(Sonix src/sonix_harness.c)
target_include_directories(Sonix PRIVATE src)

# Emscripten settings
if(EMSCRIPTEN)
  set_target_properties(Sonix PROPERTIES
    OUTPUT_NAME "Sonix"
    SUFFIX ".js"
  )
  target_link_options(Sonix PRIVATE
    "SHELL:-s WASM=1"
    "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
    "SHELL:-s EXPORT_NAME='createSonix'"
    "SHELL:-s EXPORTED_FUNCTIONS=['_sonix_init','_sonix_start','_sonix_stop','_sonix_render','_sonix_set_sample_rate','_sonix_set_solo_channel','_sonix_set_mute_mask','_sonix_set_isolate_mask','_sonix_set_stereo_mix','_sonix_get_format','_sonix_get_num_channels','_sonix_get_num_instruments','_sonix_get_num_samples','_sonix_get_format_name','_sonix_get_error','_sonix_get_instrument_name','_sonix_is_finished','_sonix_get_display_row','_sonix_get_scope_count','_sonix_get_channel_scope','_sonix_get_channel_instruments','_sonix_memfs_add','_sonix_memfs_clear','_sonix_load_instruments','_sonix_synth_is_synth','_sonix_synth_get_base_vol','_sonix_synth_get_port_flag','_sonix_synth_get_c2','_sonix_synth_get_c4','_sonix_synth_get_filter_base','_sonix_synth_get_filter_range','_sonix_synth_get_filter_env_sens','_sonix_synth_get_env_scan_rate','_sonix_synth_get_env_loop_mode','_sonix_synth_get_env_delay_init','_sonix_synth_get_env_vol_scale','_sonix_synth_get_env_pitch_scale','_sonix_synth_get_slide_rate','_sonix_synth_get_wave','_sonix_synth_get_env_table','_sonix_synth_set_is_synth','_sonix_synth_set_vol_params','_sonix_synth_set_blend_params','_sonix_synth_set_filter_params','_sonix_synth_set_env_params','_sonix_synth_set_slide_rate','_sonix_synth_set_wave','_sonix_synth_set_env_table','_sonix_synth_get_lfo_wave','_sonix_synth_set_lfo_wave','_sonix_synth_get_eg_level','_sonix_synth_set_eg_level','_sonix_synth_get_eg_rate','_sonix_synth_set_eg_rate','_sonix_init_scratch','_sonix_render_synth_note','_malloc','_free']"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','HEAPU8','HEAPF32','UTF8ToString']"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=4194304"
    "SHELL:-s STACK_SIZE=65536"
    -O2
  )
endif()
