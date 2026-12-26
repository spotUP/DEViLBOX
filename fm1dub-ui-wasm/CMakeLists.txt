cmake_minimum_required(VERSION 3.13)
project(Fm1DubUI C)

# DUB-1 screen module (silent): upstream web/emu/amb_web.c + firmware UI. See README.md.
add_executable(Fm1DubUI src/fm1dub_ui_shim.c src/fm1dub_ui_engine.c)
target_compile_definitions(Fm1DubUI PRIVATE EN_HOST EN_WEB DUB1_CUES=0 EN_VERSION="DEV")
target_include_directories(Fm1DubUI PRIVATE upstream/firmware/src upstream/firmware/src/dsp gen)
target_compile_options(Fm1DubUI PRIVATE -O2 -ffp-contract=off -std=gnu99
  -Wno-unused-function -Wno-unused-parameter -Wno-unused-variable)
set_target_properties(Fm1DubUI PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}/../public/fm1dub-ui
  SUFFIX ".js")
set(FM1UI_EXPORTS "['_fm1dub_ui_num_params','_fm1dub_ui_boot','_fm1dub_ui_tick','_fm1dub_ui_par_get',\
'_fm1dub_ui_par_set','_fm1dub_ui_changed','_fm1dub_ui_changed_buf','_fm1dub_ui_key_note',\
'_fm1dub_ui_commands','_fm1dub_ui_commands_buf','_fm1dub_ui_playing','_fm1dub_ui_hits','_fm1dub_ui_stop','_web_buttons','_web_keys','_web_enc',\
'_web_fb','_web_blits','_web_lit_buttons','_web_lit_keys','_web_cpu','_web_now','_web_set_buf','_web_set_load',\
'_web_peek','_malloc','_free']")
target_link_options(Fm1DubUI PRIVATE -O2
  "SHELL:-s MODULARIZE=1" "SHELL:-s EXPORT_NAME=createFm1DubUI"
  "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,onRuntimeInitialized]"
  "SHELL:-s EXPORTED_FUNCTIONS=${FM1UI_EXPORTS}"
  "SHELL:-s EXPORTED_RUNTIME_METHODS=[HEAPU8,HEAPU16,HEAP32,HEAPU32,wasmMemory]"
  "SHELL:-s FILESYSTEM=0" "SHELL:-s ALLOW_MEMORY_GROWTH=1" "SHELL:-s INITIAL_MEMORY=33554432"
  "SHELL:-s STACK_SIZE=1048576" "SHELL:-s ENVIRONMENT=web,worker" "SHELL:-s WASM=1")
