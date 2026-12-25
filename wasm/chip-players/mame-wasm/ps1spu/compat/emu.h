// license:BSD-3-Clause
// The part of MAME's emu.h that the PlayStation SPU device uses, so the files in
// ../upstream build unchanged. Private to this chip: the shared mame-compat/emu.h
// has other shapes for the same names.
#ifndef PS1SPU_COMPAT_EMU_H
#define PS1SPU_COMPAT_EMU_H

#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iterator>
#include <memory>
#include <vector>

using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;
using offs_t = uint32_t;

#define ATTR_COLD
#define NAME(x) x
#define FUNC(x) 0
#define save_item(...) ((void)0)
#define save_pointer(...) ((void)0)

struct machine_config {};
struct device_type_tag {};
#define DECLARE_DEVICE_TYPE(Type, Class) extern const device_type_tag Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_tag Type;

class device_t
{
public:
	device_t(const machine_config &, const device_type_tag &, const char *, device_t *, u32 clock) : m_clock(clock) {}
	virtual ~device_t() = default;
	u32 clock() const { return m_clock; }

protected:
	virtual void device_start() = 0;
	virtual void device_reset() {}
	virtual void device_post_load() {}
	virtual void device_stop() {}

private:
	u32 m_clock;
};

enum sound_stream_flags : u32 { STREAM_DEFAULT_FLAGS = 0 };

// PS1SPUSynth.cpp calls spu_device::generate() itself, so the stream never runs.
class sound_stream
{
public:
	void update() {}
	int samples() const { return 0; }
	void put_int(int, int, int, int) {}
};

class device_sound_interface
{
public:
	device_sound_interface(const machine_config &, device_t &) {}
	virtual ~device_sound_interface() = default;
	virtual void sound_stream_update(sound_stream &stream) = 0;

protected:
	sound_stream *stream_alloc(int, int, u32, sound_stream_flags) { return &m_the_stream; }

private:
	sound_stream m_the_stream;
};

class devcb_write_line
{
public:
	explicit devcb_write_line(device_t &) {}
	devcb_write_line &bind() { return *this; }
	template <typename... T> void set(T &&...) {}
	void operator()(int) {}
};

/** make_unique<T[]> of the C++ library already clears the array. */
template <class T> std::unique_ptr<T> make_unique_clear(size_t size) { return std::make_unique<T>(size); }

#endif
