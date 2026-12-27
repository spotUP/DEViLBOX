#include <emscripten.h>
#include <map>
#include "emu.h"
#include "es5506.h"
#include "es5503.h"
#include "roland_sa.h"
#include "swp30.h"
#include "segapcm.h"
#include "iremga20.h"
#include "upd933.h"
#include "es5510.h"

// Implementation of the device code
#include "es5506.cpp"
#include "es5503.cpp"
#include "roland_sa.cpp"
#include "swp30.cpp"
#include "segapcm.cpp"
#include "iremga20.cpp"
#include "upd933.cpp"
#include "es5510.cpp"
#include "vfx_effects.h"

// Global banks for stubs to access
uint8_t* g_rom_banks[ROM_BANK_COUNT] = {};
uint32_t g_rom_sizes[ROM_BANK_COUNT] = {};

/**
 * Proxy classes to expose protected MAME methods
 */
class es5506_device_proxy : public es5506_device {
public:
    es5506_device_proxy(const machine_config &mconfig, const char *tag, device_t *owner, u32 clock)
        : es5506_device(mconfig, tag, owner, clock) {}
    void start() { device_start(); }
    void reset() { device_reset(); }
    void update(sound_stream &stream) { sound_stream_update(stream); }
};

class es5503_device_proxy : public es5503_device {
public:
    es5503_device_proxy(const machine_config &mconfig, const char *tag, device_t *owner, u32 clock)
        : es5503_device(mconfig, tag, owner, clock) {}
    void start() { device_start(); }
    void reset() { device_reset(); }
    void update(sound_stream &stream) { sound_stream_update(stream); }
};

class roland_sa_device_proxy : public roland_sa_device {
public:
    roland_sa_device_proxy(const machine_config &mconfig, const char *tag, device_t *owner, u32 clock)
        : roland_sa_device(mconfig, tag, owner, clock) {}
    void start() { device_start(); }
    void reset() { device_reset(); }
    void update(sound_stream &stream) { sound_stream_update(stream); }
};

class swp30_device_proxy : public swp30_device {
public:
    swp30_device_proxy(const machine_config &mconfig, const char *tag, device_t *owner, u32 clock)
        : swp30_device(mconfig, tag, owner, clock) {}
    void start() { device_start(); host_wave_bank(ROM_BANK_SWP30_WAVE); map(m_bus); }
    void reset() { device_reset(); }
    // 1<<21 is one voice at no attenuation: the chip's own DAC scale (adc_step >>4, then 1<<17).
    void update(sound_stream &stream) {
        for (int i = 0; i < stream.samples(); i++) {
            s32 left, right;
            host_frame(left, right);
            stream.put_int(0, i, left, 1 << 21);
            stream.put_int(1, i, right, 1 << 21);
        }
    }
    u16 bus_read(offs_t word) { return m_bus.read16(static_cast<swp30_device*>(this), word); }
    void bus_write(offs_t word, u16 data) { m_bus.write16(static_cast<swp30_device*>(this), word, data); }
private:
    address_map m_bus;
};

class segapcm_device_proxy : public segapcm_device {
public:
    segapcm_device_proxy(const machine_config &mconfig, const char *tag, device_t *owner, u32 clock)
        : segapcm_device(mconfig, tag, owner, clock) {}
    void start() { device_start(); }
    void reset() { device_reset(); }
    void update(sound_stream &stream) { sound_stream_update(stream); }
};

class iremga20_device_proxy : public iremga20_device {
public:
    iremga20_device_proxy(const machine_config &mconfig, const char *tag, device_t *owner, u32 clock)
        : iremga20_device(mconfig, tag, owner, clock) {}
    void start() { device_start(); }
    void reset() { device_reset(); }
    void update(sound_stream &stream) { sound_stream_update(stream); }
};

class upd933_device_proxy : public upd933_device {
public:
    upd933_device_proxy(const machine_config &mconfig, const char *tag, device_t *owner, u32 clock)
        : upd933_device(mconfig, tag, owner, clock) {}
    void start() { device_start(); }
    void reset() { device_reset(); }
    void update(sound_stream &stream) { sound_stream_update(stream); }
};

// Instance tracking
enum SynthType {
    TYPE_VFX,      // ES5506 (Ensoniq VFX)
    TYPE_DOC,      // ES5503 (Ensoniq DOC)
    TYPE_RSA,      // Roland SA
    TYPE_SWP30,    // Yamaha SWP30 (MU-2000)
    TYPE_SEGAPCM,  // Sega PCM (arcade)
    TYPE_GA20,     // Irem GA20 (arcade)
    TYPE_UPD933    // Casio CZ Phase Distortion
};

struct SynthInstance {
    SynthType type;
    device_t* device;
    sound_stream stream;
    std::unique_ptr<VfxOutput> vfx; // the VFX's output path: bus pairs, effect chip, rate conversion
    
    ~SynthInstance() {
        if (device) delete device;
    }
};

static std::map<int, SynthInstance*> g_instances;
static int g_next_handle = 1;
static uint8_t g_mconfig_dummy[1024]; // Stub machine config

extern "C" {

// Instance Management
EMSCRIPTEN_KEEPALIVE
int mame_create_instance(int type, uint32_t clock) {
    SynthInstance* inst = new SynthInstance();
    inst->type = (SynthType)type;
    
    if (type == TYPE_VFX) {
        auto* dev = new es5506_device_proxy(*(machine_config*)g_mconfig_dummy, "vfx", nullptr, clock);
        dev->set_channels(4); // Aux, Dry, FX1, FX2: chosen per voice by the CA bits; CA 0 plays as before
        dev->start();
        dev->reset();
        inst->device = dev;
        inst->stream.m_views.resize(8);
        inst->vfx = std::make_unique<VfxOutput>(double(clock) / (16 * 32));
    } else if (type == TYPE_DOC) {
        auto* dev = new es5503_device_proxy(*(machine_config*)g_mconfig_dummy, "doc", nullptr, clock);
        dev->start();
        dev->reset();
        inst->device = dev;
        inst->stream.m_views.resize(2);
    } else if (type == TYPE_RSA) {
        auto* dev = new roland_sa_device_proxy(*(machine_config*)g_mconfig_dummy, "rsa", nullptr, clock);
        dev->start();
        dev->reset();
        inst->device = dev;
        inst->stream.m_views.resize(2);
    } else if (type == TYPE_SWP30) {
        auto* dev = new swp30_device_proxy(*(machine_config*)g_mconfig_dummy, "swp30", nullptr, clock);
        dev->start();
        dev->reset();
        inst->device = dev;
        inst->stream.m_views.resize(2);
    } else if (type == TYPE_SEGAPCM) {
        auto* dev = new segapcm_device_proxy(*(machine_config*)g_mconfig_dummy, "segapcm", nullptr, clock);
        dev->start();
        dev->reset();
        inst->device = dev;
        inst->stream.m_views.resize(2);
    } else if (type == TYPE_GA20) {
        auto* dev = new iremga20_device_proxy(*(machine_config*)g_mconfig_dummy, "ga20", nullptr, clock);
        dev->start();
        dev->reset();
        inst->device = dev;
        inst->stream.m_views.resize(2);
    } else if (type == TYPE_UPD933) {
        auto* dev = new upd933_device_proxy(*(machine_config*)g_mconfig_dummy, "upd933", nullptr, clock);
        dev->start();
        dev->reset();
        inst->device = dev;
        inst->stream.m_views.resize(1); // UPD933 is mono
    }

    int handle = g_next_handle++;
    g_instances[handle] = inst;
    return handle;
}

EMSCRIPTEN_KEEPALIVE
void mame_delete_instance(int handle) {
    if (g_instances.count(handle)) {
        delete g_instances[handle];
        g_instances.erase(handle);
    }
}

// Common IO
EMSCRIPTEN_KEEPALIVE
void mame_write(int handle, uint32_t offset, uint8_t data) {
    if (g_instances.count(handle)) {
        auto* inst = g_instances[handle];
        if (inst->type == TYPE_VFX) ((es5506_device*)inst->device)->write(offset, data);
        else if (inst->type == TYPE_DOC) ((es5503_device*)inst->device)->write(offset, data);
        else if (inst->type == TYPE_RSA) ((roland_sa_device*)inst->device)->write(offset, data);
        else if (inst->type == TYPE_SWP30) ((swp30_device_proxy*)inst->device)->bus_write(offset, data);
        else if (inst->type == TYPE_SEGAPCM) ((segapcm_device*)inst->device)->write(offset, data);
        else if (inst->type == TYPE_GA20) ((iremga20_device*)inst->device)->write(offset, data);
        else if (inst->type == TYPE_UPD933) ((upd933_device*)inst->device)->write(data); // UPD933 uses serial writes
    }
}

EMSCRIPTEN_KEEPALIVE
void mame_write16(int handle, uint32_t offset, uint16_t data) {
    if (g_instances.count(handle)) {
        auto* inst = g_instances[handle];
        if (inst->type == TYPE_VFX) {
            auto* dev = (es5506_device*)inst->device;
            // The ES5506 latch is big-endian: the byte at the lower offset is the high one.
            dev->write(offset, (data >> 8) & 0xFF);
            dev->write(offset + 1, data & 0xFF);
        } else if (inst->type == TYPE_SWP30) {
            ((swp30_device_proxy*)inst->device)->bus_write(offset, data);
        }
    }
}

EMSCRIPTEN_KEEPALIVE
uint8_t mame_read(int handle, uint32_t offset) {
    if (g_instances.count(handle)) {
        auto* inst = g_instances[handle];
        if (inst->type == TYPE_VFX) return ((es5506_device*)inst->device)->read(offset);
        else if (inst->type == TYPE_DOC) return ((es5503_device*)inst->device)->read(offset);
        else if (inst->type == TYPE_SWP30) return ((swp30_device_proxy*)inst->device)->bus_read(offset);
        else if (inst->type == TYPE_SEGAPCM) return ((segapcm_device*)inst->device)->read(offset);
        else if (inst->type == TYPE_GA20) return ((iremga20_device*)inst->device)->read(offset);
        else if (inst->type == TYPE_UPD933) return ((upd933_device*)inst->device)->read();
    }
    return 0;
}

// 16-bit register read; only the SWP30 has a 16-bit bus here.
EMSCRIPTEN_KEEPALIVE
uint16_t mame_read16(int handle, uint32_t offset) {
    auto it = g_instances.find(handle);
    if (it == g_instances.end() || it->second->type != TYPE_SWP30) return 0;
    return ((swp30_device_proxy*)it->second->device)->bus_read(offset);
}

EMSCRIPTEN_KEEPALIVE
void mame_render(int handle, float* outL, float* outR, uint32_t numSamples) {
    if (g_instances.count(handle)) {
        auto* inst = g_instances[handle];
        if (inst->type == TYPE_VFX) {
            auto* dev = (es5506_device_proxy*)inst->device;
            inst->vfx->render(outL, outR, numSamples, [&](float* pairs) {
                inst->stream.m_samples = 1;
                for (int c = 0; c < 8; c++) inst->stream.m_views[c].m_buffer = &pairs[c];
                dev->update(inst->stream);
            });
            return;
        }
        inst->stream.m_samples = numSamples;
        inst->stream.m_views[0].m_buffer = outL;
        inst->stream.m_views[0].m_samples = numSamples;
        if (inst->stream.m_views.size() > 1) {
            inst->stream.m_views[1].m_buffer = outR;
            inst->stream.m_views[1].m_samples = numSamples;
        }

        if (inst->type == TYPE_DOC) ((es5503_device_proxy*)inst->device)->update(inst->stream);
        else if (inst->type == TYPE_RSA) ((roland_sa_device_proxy*)inst->device)->update(inst->stream);
        else if (inst->type == TYPE_SWP30) ((swp30_device_proxy*)inst->device)->update(inst->stream);
        else if (inst->type == TYPE_SEGAPCM) ((segapcm_device_proxy*)inst->device)->update(inst->stream);
        else if (inst->type == TYPE_GA20) ((iremga20_device_proxy*)inst->device)->update(inst->stream);
        else if (inst->type == TYPE_UPD933) {
            ((upd933_device_proxy*)inst->device)->update(inst->stream);
            // Copy mono to stereo
            for (uint32_t i = 0; i < numSamples; i++) outR[i] = outL[i];
        }
    }
}

static VfxOutput* vfx_output(int handle) {
    auto it = g_instances.find(handle);
    return it == g_instances.end() ? nullptr : it->second->vfx.get();
}

// VFX effect chip. The programs come from the user's own OS ROM 2.10B (two 64 KB halves); 1 = accepted.
EMSCRIPTEN_KEEPALIVE
int mame_vfx_fx_set_firmware(const uint8_t* high, uint32_t highSize, const uint8_t* low, uint32_t lowSize) {
    return VfxEffects::set_firmware(high, highSize, low, lowSize);
}

// Effect by its number on the VFX panel, 0-21; any other number turns the chip off. Returns 0 when it loaded.
EMSCRIPTEN_KEEPALIVE
int mame_vfx_fx_select(int handle, int effect) {
    auto* out = vfx_output(handle);
    return out ? out->select(effect) : -1;
}

// Effect setting 0-9 as the firmware stores it (one byte). Returns the firmware errors since the effect loaded, 0 when all is well.
EMSCRIPTEN_KEEPALIVE
int mame_vfx_fx_set_param(int handle, int index, int value) {
    auto* out = vfx_output(handle);
    return out && out->effects ? out->effects->set_param(index, value) : -1;
}

EMSCRIPTEN_KEEPALIVE
int mame_vfx_fx_get_param(int handle, int index) {
    auto* out = vfx_output(handle);
    return out && out->effects ? out->effects->get_param(index) : -1;
}

// Modulation source of the effect (0 Key Gate ... 10 Patch Select, see VfxEffects::set_controller), value 0-127.
EMSCRIPTEN_KEEPALIVE
void mame_vfx_fx_set_controller(int handle, int source, int value) {
    if (auto* out = vfx_output(handle)) out->set_controller(source, value);
}

// What the effect does to one click: see VfxEffects::impulse. `settings` = 10 bytes, `out` = room for `points` floats.
EMSCRIPTEN_KEEPALIVE
int mame_vfx_fx_impulse(int effect, const uint8_t* settings, int bus, float* out, int points, int framesPerPoint, double chipRate) {
    return VfxEffects::impulse(effect, settings, bus, out, points, framesPerPoint, chipRate);
}

// Output rate of a VFX instance. 0 (the default) gives one chip sample per output frame.
EMSCRIPTEN_KEEPALIVE
void mame_vfx_set_output_rate(int handle, double rate) {
    if (auto* out = vfx_output(handle)) out->set_rate(rate);
}

// Global ROM loading
EMSCRIPTEN_KEEPALIVE
void mame_set_rom(int bank, uint8_t* data, uint32_t size) {
    if (bank >= 0 && bank < ROM_BANK_COUNT) {
        g_rom_banks[bank] = data;
        g_rom_sizes[bank] = size;
        for (auto const& [handle, inst] : g_instances) {
            if (inst->type == TYPE_DOC) {
                auto* doc = (es5503_device_proxy*)inst->device;
                doc->m_rom_base = data;
                doc->m_rom_size = size;
            }
        }
    }
}

EMSCRIPTEN_KEEPALIVE
void mame_add_midi_event(int handle, uint8_t* data, uint32_t length) {
    if (g_instances.count(handle)) {
        // Future SysEx handling
    }
}

EMSCRIPTEN_KEEPALIVE
void rsa_load_roms(int handle, uint8_t* ic5, uint8_t* ic6, uint8_t* ic7) {
    if (g_instances.count(handle)) {
        auto* inst = g_instances[handle];
        if (inst->type == TYPE_RSA) {
            ((roland_sa_device*)inst->device)->load_roms(ic5, ic6, ic7);
        }
    }
}

}
