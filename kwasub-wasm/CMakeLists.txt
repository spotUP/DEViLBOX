cmake_minimum_required(VERSION 3.13)
project(KWasub LANGUAGES C)

set(CMAKE_C_STANDARD 99)

# one translation unit: src/kwasub_shim.c includes upstream/firmware/src/ksub.c (K-WASUB, GPL-3.0-only, see
# upstream/SOURCE.txt); KAWA_WASM is upstream's own browser build (its host: upstream/web/wasm_host.c)
add_executable(KWasub src/kwasub_shim.c)

target_include_directories(KWasub PRIVATE src upstream/firmware/src upstream/firmware/gen upstream/web)
target_compile_definitions(KWasub PRIVATE KAWA_WASM "APP_VER=\"1.2.20b\"")

set(OUTPUT_DIR "${CMAKE_SOURCE_DIR}/../public/kwasub")
set_target_properties(KWasub PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}"
  OUTPUT_NAME "KWasub"
  SUFFIX ".js"
)

set(EXPORTED_FUNCTIONS
  "_kwasub_all_notes_off"
  "_kwasub_command"
  "_kwasub_create"
  "_kwasub_destroy"
  "_kwasub_get_param"
  "_kwasub_load_preset"
  "_kwasub_note_off"
  "_kwasub_note_on"
  "_kwasub_num_params"
  "_kwasub_num_presets"
  "_kwasub_param_default"
  "_kwasub_param_format"
  "_kwasub_param_label"
  "_kwasub_param_max"
  "_kwasub_param_min"
  "_kwasub_param_name"
  "_kwasub_param_text"
  "_kwasub_pitch_bend"
  "_kwasub_playing"
  "_kwasub_preset_name"
  "_kwasub_preset_param"
  "_kwasub_preset_style"
  "_kwasub_process"
  "_kwasub_set_bpm"
  "_kwasub_set_param"
  "_kwasub_style_name"
  "_malloc"
  "_free"
)

string(JOIN "," EXPORTED_FUNCS_STR ${EXPORTED_FUNCTIONS})

target_link_options(KWasub PRIVATE
  -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]"
  "SHELL:-s EXPORT_NAME=createKWasub"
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

# -ffreestanding -fno-builtin as upstream's own build (BUILDING.md): its libc.c's memset must not become a call to itself
target_compile_options(KWasub PRIVATE -O2 -ffreestanding -fno-builtin -std=gnu99 -Wno-constant-conversion -Wno-unused-const-variable -Wno-unused-function -Wno-unused-variable -Wno-unused-but-set-variable)

# The screen module (silent): the same ksub.c with its main loop (app_step) running, for the hardware UI's screen,
# buttons, keys and encoders. The sound stays on KWasub. See src/kwasub_ui_shim.c.
add_executable(KWasubUI src/kwasub_ui_shim.c)
target_include_directories(KWasubUI PRIVATE src upstream/firmware/src upstream/firmware/gen upstream/web)
target_compile_definitions(KWasubUI PRIVATE KAWA_WASM "APP_VER=\"1.2.20b\"")
set_target_properties(KWasubUI PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../public/kwasub-ui"
  OUTPUT_NAME "KWasubUI"
  SUFFIX ".js"
)
set(KWASUB_UI_EXPORTS "['_kwasub_ui_num_params','_kwasub_ui_boot','_kwasub_ui_tick','_kwasub_ui_par_get',\
'_kwasub_ui_par_set','_kwasub_ui_load_preset','_kwasub_ui_changed','_kwasub_ui_changed_buf','_kwasub_ui_button',\
'_kwasub_ui_keys','_kwasub_ui_turn','_kwasub_ui_screen','_kwasub_ui_screen_gen','_kwasub_ui_lit_buttons',\
'_kwasub_ui_lit_keys','_kwasub_ui_key_note','_kwasub_ui_commands','_kwasub_ui_commands_buf','_kwasub_ui_playing',\
'_kwasub_ui_stop','_malloc','_free']")
target_link_options(KWasubUI PRIVATE -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s EXPORT_NAME=createKWasubUI"
  "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,onRuntimeInitialized]"
  "SHELL:-s EXPORTED_FUNCTIONS=${KWASUB_UI_EXPORTS}"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[HEAPU8,HEAPU16,HEAPU32]"
  "SHELL:-s FILESYSTEM=0" "SHELL:-s ALLOW_MEMORY_GROWTH=1" "SHELL:-s INITIAL_MEMORY=8388608"
  "SHELL:-s STACK_SIZE=262144" "SHELL:-s ENVIRONMENT=web,worker" "SHELL:-s WASM=1")
target_compile_options(KWasubUI PRIVATE -O2 -ffreestanding -fno-builtin -std=gnu99 -Wno-constant-conversion -Wno-unused-const-variable -Wno-unused-function -Wno-unused-variable -Wno-unused-but-set-variable)
