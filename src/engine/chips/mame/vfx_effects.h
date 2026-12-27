#ifndef VFX_EFFECTS_H
#define VFX_EFFECTS_H

/**
 * The Ensoniq VFX output path: ES5506 output pairs -> ES5510 effect chip -> output rate.
 *
 * The effect programs and their parameter scaling are not here: the user's own OS ROM 2.10B runs on a 68000
 * core (Musashi) and drives the chip through its host port, as on the real synth.
 * Addresses: thoughts/spot/reports/vfx-es5510-stage1-2026-12-27.md. The feed loop follows MAME esqpump.cpp (BSD-3-Clause).
 */

extern "C" {
#include <cmath>
#include "m68k.h"
}

class es5510_device_proxy : public es5510_device {
public:
    es5510_device_proxy(const machine_config &mconfig) : es5510_device(mconfig, "esp", nullptr, 10000000) {}
    // MAME's constructor leaves some registers unset; start from zero so every load is the same.
    static void* operator new(size_t size) { return calloc(1, size); }
    static void operator delete(void* p) { free(p); }
    void start() {
        device_start();
        device_reset();
        set_HALT(true);
        host_w(0x1f, 0); // with the HALT pin asserted this stops the chip, so the host may load it
    }
};

class VfxEffects {
public:
    static constexpr int EFFECTS = 22, PARAMS = 10, CONTROLLERS = 11;

    static int set_firmware(const uint8_t* high, uint32_t high_size, const uint8_t* low, uint32_t low_size) {
        // Every address below belongs to this OS version, so no other ROM is accepted.
        if (high_size != HALF || low_size != HALF || crc32(high) != 0x59853be8 || crc32(low) != 0xc51b19cd) return 0;
        s_rom.resize(HALF * 2);
        for (uint32_t i = 0; i < HALF; i++) { s_rom[i * 2] = high[i]; s_rom[i * 2 + 1] = low[i]; }
        return 1;
    }
    static bool has_firmware() { return !s_rom.empty(); }

    /** Reset the chip and let the firmware load an effect with its default settings. Returns the firmware's error count. */
    int load(int panel_number) {
        m_errors = 0;
        m_tick = 0;
        memset(m_ram, 0, sizeof m_ram);
        m_esp.reset(new es5510_device_proxy(m_config));
        m_esp->start();
        s_current = this;

        for (int v = 2; v < 64; v++) write32(v * 4, EXCEPTION);
        write32(10 * 4, read32(ROM + 10 * 4)); // line-A opcodes: the firmware's own handler
        for (int t = 0; t < 16; t++) write32((32 + t) * 4, t ? OS_TRAP : ERROR_TRAP);
        write16(OS_TRAP, 0x4e73); // rte: the operating system calls do nothing here
        write32(0, STACK);
        m68k_init();
        m68k_set_cpu_type(M68K_CPU_TYPE_68000);
        m68k_pulse_reset();

        const int effect = read8(PANEL_TO_DESCRIPTOR + panel_number);
        m_descriptor = DESCRIPTORS + 16 * effect;
        const int program = read8(m_descriptor + 5);
        write8(SETTINGS + 20, effect);
        for (int i = 0; i < PARAMS; i++) write8(SETTINGS + 2 * i, read8(m_descriptor + 6 + i));
        write16(0xff8560, 127); // master volume
        write32(0xff878e, m_descriptor);
        write8(0xff877c, effect);
        write8(0xff8788, program);

        call(CHIP_RESET);
        m68k_set_reg(M68K_REG_D0, program);
        call(LOAD_PROGRAM);
        if (const unsigned init = read16(m_descriptor)) call(ROM | init);
        apply_params();
        return m_errors;
    }

    int get_param(int index) const {
        return index < 0 || index >= PARAMS ? -1 : m_ram[(SETTINGS + 2 * index) & 0xffff];
    }

    /** Returns the firmware's error count since the load, the timer routine included. */
    int set_param(int index, int value) {
        if (index < 0 || index >= PARAMS || value < 0 || value > 255) return -1;
        s_current = this;
        write8(SETTINGS + 2 * index, value);
        apply_params();
        return m_errors;
    }

    /**
     * A modulation source of the effect, numbered as the Modulation Source setting: 0 Key Gate (a latch the
     * effect timer reads and clears, firmware 0xc096d8), 1 Keyboard, 2 Velocity, 3 Pressure, 4 Pitch Wheel,
     * 5 Modulation Wheel, 6 Modulation Pedal, 7 Xcontrol, 8 Sustain Pedal, 9 Timbre, 10 Patch Select.
     * The effect timer reads the byte (0..127) every 12 ms.
     */
    void set_controller(int source, int value) {
        if (source < 0 || source >= CONTROLLERS) return;
        s_current = this;
        const unsigned offset = read16(SOURCE_TABLE + 2 * source);
        if (source == 0) write8(KEY_GATE, value);
        else if (offset) write8(SOURCE_BASE + offset, value);
    }

    /** One chip sample: in = Dry, FX1, FX2 (left, right each), out = the chip's output pair, all full scale 1. */
    void frame(const float* in, float& left, float& right, double chip_rate) {
        for (int i = 0; i < 6; i++) m_esp->ser_w(i, s16(std::max(-32768.f, std::min(32767.f, in[i] * 32768.f))));
        if ((m_tick -= 1) <= 0) { // the firmware's 12 ms effect timer (LFOs of the flangers, phasers, rotary)
            m_tick += 0.012 * chip_rate;
            s_current = this;
            call(EFFECT_TICK);
        }
        if (!m_halted) m_esp->run_once();
        left = m_esp->ser_r(6) / 32768.f;
        right = m_esp->ser_r(7) / 32768.f;
    }

    // The 68000's bus: OS RAM (mirrored low and high), the OS ROM and the chip's host port.
    /**
     * The chip's own answer to one full scale sample, for the panel's plot: a chip of its own with the chosen effect
     * and the 10 setting bytes, the sample on input pair `bus` (0 Dry, 1 FX1, 2 FX2, both sides), then `points`
     * values = the highest output level in each stretch of `frames_per_point` chip samples. No modulation source
     * is fed (no key is down). Returns the firmware's error count, -1 for no firmware or a wrong argument.
     */
    static int impulse(int panel_number, const uint8_t* settings, int bus, float* out, int points, int frames_per_point, double chip_rate) {
        if (!has_firmware() || panel_number < 0 || panel_number >= EFFECTS || bus < 0 || bus > 2 || points < 1 || frames_per_point < 1) return -1;
        VfxEffects* const playing = s_current;
        auto chip = std::make_unique<VfxEffects>();
        chip->load(panel_number);
        for (int i = 0; i < PARAMS; i++) chip->set_param(i, settings[i]);
        float in[6] = {};
        in[bus * 2] = in[bus * 2 + 1] = 1;
        for (int p = 0; p < points && !chip->m_errors; p++) {
            float top = 0, left, right;
            for (int f = 0; f < frames_per_point; f++) {
                chip->frame(in, left, right, chip_rate);
                in[bus * 2] = in[bus * 2 + 1] = 0;
                top = std::max(top, std::max(std::fabs(left), std::fabs(right)));
            }
            out[p] = top;
        }
        s_current = playing;
        return chip->m_errors;
    }

    static unsigned read8(unsigned a) {
        a &= 0xffffff;
        if (a < 0x8000 || a >= 0xff0000) return s_current->m_ram[a & 0xffff];
        if (a >= ROM && a < ROM + 2 * HALF) return s_rom[a - ROM];
        if (a >= HOST_PORT && a < HOST_PORT + 0x200 && (a & 1)) {
            address_space unused;
            return s_current->m_esp->host_r(unused, (a - HOST_PORT) >> 1);
        }
        return 0;
    }
    static void write8(unsigned a, unsigned v) {
        a &= 0xffffff;
        v &= 0xff;
        VfxEffects& fx = *s_current;
        if (a < 0x8000 || a >= 0xff0000) fx.m_ram[a & 0xffff] = v;
        else if (a >= HOST_PORT && a < HOST_PORT + 0x200 && (a & 1)) fx.m_esp->host_w((a - HOST_PORT) >> 1, v);
        else if (a == 0x28001f && (v & 0x40)) fx.m_halted = true;
        else if (a == 0x28001d && (v & 0x40)) fx.m_halted = false;
    }
    static unsigned read16(unsigned a) { return read8(a) << 8 | read8(a + 1); }
    static unsigned read32(unsigned a) { return read16(a) << 16 | read16(a + 2); }
    static void write16(unsigned a, unsigned v) { write8(a, v >> 8); write8(a + 1, v); }
    static void write32(unsigned a, unsigned v) { write16(a, v >> 16); write16(a + 2, v); }

private:
    static constexpr uint32_t HALF = 0x10000;
    // OS 2.10B
    static constexpr unsigned ROM = 0xc00000, HOST_PORT = 0x260000;
    static constexpr unsigned CHIP_RESET = 0xc08f30, LOAD_PROGRAM = 0xc08ff8, APPLY_SETTINGS = 0xc095e4,
        APPLY_MIX = 0xc09230, EFFECT_TICK = 0xc09634, DESCRIPTORS = 0xc11e5c, PANEL_TO_DESCRIPTOR = 0xc017ea;
    static constexpr unsigned SETTINGS = 0xffa822, STACK = 0xff7f00;
    static constexpr unsigned SOURCE_TABLE = 0xc14b7c, SOURCE_BASE = 0xffa386, KEY_GATE = 0xff874a;
    // Ours: where a routine returns to, and where traps and exceptions land
    static constexpr unsigned RETURN = 0x3000, OS_TRAP = 0x2000, ERROR_TRAP = 0x2010, EXCEPTION = 0x2020;

    void apply_params() {
        call(APPLY_SETTINGS);
        call(APPLY_MIX);
    }

    void call(unsigned pc) {
        m68k_set_reg(M68K_REG_A3, 0xff000000 | SETTINGS);
        m68k_set_reg(M68K_REG_A4, m_descriptor);
        write32(STACK - 4, RETURN);
        m68k_set_reg(M68K_REG_SR, 0x2700);
        m68k_set_reg(M68K_REG_SP, STACK - 4);
        m68k_set_reg(M68K_REG_PC, pc);
        for (int i = 0; i < 4000000; i++) {
            const unsigned at = m68k_get_reg(nullptr, M68K_REG_PC);
            if (at == RETURN) return;
            if (at == ERROR_TRAP || at == EXCEPTION) break;
            m68k_execute(1);
        }
        m_errors++;
    }

    static uint32_t crc32(const uint8_t* data) {
        uint32_t crc = ~0u;
        for (uint32_t i = 0; i < HALF; i++) {
            crc ^= data[i];
            for (int b = 0; b < 8; b++) crc = crc >> 1 ^ (crc & 1 ? 0xedb88320 : 0);
        }
        return ~crc;
    }

    static inline std::vector<uint8_t> s_rom;
    static inline VfxEffects* s_current = nullptr; // Musashi is one global CPU: whose bus it sees

    machine_config m_config;
    std::unique_ptr<es5510_device_proxy> m_esp;
    uint8_t m_ram[0x10000];
    unsigned m_descriptor = 0;
    bool m_halted = true;
    double m_tick = 0;
    int m_errors = 0;
};

extern "C" {
unsigned m68k_read_memory_8(unsigned a) { return VfxEffects::read8(a); }
unsigned m68k_read_memory_16(unsigned a) { return VfxEffects::read16(a); }
unsigned m68k_read_memory_32(unsigned a) { return VfxEffects::read32(a); }
void m68k_write_memory_8(unsigned a, unsigned v) { VfxEffects::write8(a, v); }
void m68k_write_memory_16(unsigned a, unsigned v) { VfxEffects::write16(a, v); }
void m68k_write_memory_32(unsigned a, unsigned v) { VfxEffects::write32(a, v); }
}

class VfxOutput {
public:
    explicit VfxOutput(double chip_rate) : m_chip_rate(chip_rate) {}

    std::unique_ptr<VfxEffects> effects;

    int select(int panel_number) {
        effects.reset();
        if (panel_number < 0 || panel_number >= VfxEffects::EFFECTS) return 0;
        if (!VfxEffects::has_firmware()) return -1;
        effects = std::make_unique<VfxEffects>();
        const int errors = effects->load(panel_number);
        if (errors) effects.reset(); // a half loaded program must not play
        else for (int i = 1; i < VfxEffects::CONTROLLERS; i++) effects->set_controller(i, m_controllers[i]); // a load clears the firmware RAM
        return errors;
    }

    void set_controller(int source, int value) {
        if (source < 0 || source >= VfxEffects::CONTROLLERS) return;
        m_controllers[source] = uint8_t(std::max(0, std::min(127, value)));
        if (effects) effects->set_controller(source, m_controllers[source]);
    }

    void set_rate(double rate) { m_step = rate > 0 ? m_chip_rate / rate : 0; }

    /** chip_frame fills one sample of the 4 stereo pairs: Aux, Dry, FX1, FX2. */
    template<class F> void render(float* left, float* right, uint32_t frames, F chip_frame) {
        for (uint32_t i = 0; i < frames; i++) {
            if (m_step == 0) { next(left[i], right[i], chip_frame); continue; }
            for (m_pos += m_step; m_pos >= 1; m_pos -= 1) {
                for (auto& h : m_history) { h[0] = h[1]; h[1] = h[2]; h[2] = h[3]; }
                next(m_history[0][3], m_history[1][3], chip_frame);
            }
            left[i] = between(m_history[0]);
            right[i] = between(m_history[1]);
        }
    }

private:
    template<class F> void next(float& left, float& right, F chip_frame) {
        float pairs[8] = {};
        chip_frame(pairs);
        if (effects) effects->frame(pairs + 2, left, right, m_chip_rate);
        else { left = pairs[2] + pairs[4] + pairs[6]; right = pairs[3] + pairs[5] + pairs[7]; }
        left += pairs[0]; // Aux bypasses the effect chip
        right += pairs[1];
    }

    // 4-point cubic between the two middle samples
    float between(const float* h) const {
        const float t = float(m_pos);
        const float a = 0.5f * (h[2] - h[0]), b = 0.5f * (h[3] - h[1]), d = h[1] - h[2];
        return h[1] + t * (a + t * (-3 * d - 2 * a - b + t * (2 * d + a + b)));
    }

    double m_chip_rate, m_step = 0, m_pos = 0;
    float m_history[2][4] = {};
    uint8_t m_controllers[VfxEffects::CONTROLLERS] = {};
};

#endif
