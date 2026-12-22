cmake_minimum_required(VERSION 3.20)
project(DragonflyRoom VERSION 1.0.0)

# Without a build type the sources compile at -O0: the -O flag below reaches only the link step.
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
set(CMAKE_CXX_STANDARD 17)
add_executable(DragonflyRoom DragonflyRoomWASM.cpp)
target_include_directories(DragonflyRoom PRIVATE ${CMAKE_SOURCE_DIR}/../wasm-common)
set_target_properties(DragonflyRoom PROPERTIES OUTPUT_NAME "DragonflyRoom" SUFFIX ".js" RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../public/dragonfly-room")
target_link_options(DragonflyRoom PRIVATE "SHELL:-s WASM=1" "SHELL:-s MODULARIZE=1" "SHELL:-s INCOMING_MODULE_JS_API=[wasmBinary,wasmMemory,ENVIRONMENT,arguments,canvas,dynamicLibraries,elementPointerLock,instantiateWasm,locateFile,monitorRunDependencies,noExitRuntime,noInitialRun,onAbort,onExit,onRuntimeInitialized,postRun,preInit,preRun,print,printErr,setStatus,statusMessage,stderr,stdin,stdout,thisProgram,wasm,websocket]" "SHELL:-s EXPORT_NAME='createDragonflyRoom'" "SHELL:-s ALLOW_MEMORY_GROWTH=1" "SHELL:-s ENVIRONMENT='web,worker'" "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap']" "SHELL:-s EXPORTED_FUNCTIONS=['_malloc','_free','_dragonfly_room_create','_dragonfly_room_destroy','_dragonfly_room_process','_dragonfly_room_set_decay','_dragonfly_room_set_damping','_dragonfly_room_set_predelay','_dragonfly_room_set_width','_dragonfly_room_set_early_level','_dragonfly_room_set_size']" "SHELL:-s INITIAL_MEMORY=4194304" "SHELL:-s STACK_SIZE=262144" "SHELL:-s NO_EXIT_RUNTIME=1" "SHELL:-s FILESYSTEM=0" -O2)
