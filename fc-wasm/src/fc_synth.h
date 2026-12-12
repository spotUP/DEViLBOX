/* fc_synth.h - Future Composer keyboard voice API (fc_synth.c). Used by the WASM build
 * (public/fc/FC.wasm) and the native plugin (native-plugins/futurecomposer). */
#pragma once
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
void* fc_init(int sampleRate);
void  fc_dispose(void* ctx);
int   fc_create_player(void* ctx);
void  fc_destroy_player(void* ctx, int handle);
int   fc_load_instrument(void* ctx, int handle, const uint8_t* blob, int size);
void  fc_note_on(void* ctx, int handle, int midiNote, int velocity);
void  fc_note_off(void* ctx, int handle);
void  fc_render(void* ctx, int handle, float* outL, float* outR, int numSamples);
void  fc_set_param(void* ctx, int handle, int paramId, float value);
float fc_get_param(void* ctx, int handle, int paramId);
#ifdef __cplusplus
}
#endif
