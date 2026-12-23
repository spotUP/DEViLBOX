// One module behind the shim: fixed sample rate, fixed block, stereo float frames.
#ifndef CLOUDS_WARPS_UNIT_H_
#define CLOUDS_WARPS_UNIT_H_

#include <cstdint>
#include <cstdlib>
#include <cstring>

const int kMaxUnitBlock = 96;

class Unit {
 public:
  virtual ~Unit() {}
  virtual void SetParam(int id, float value) = 0;
  // in and out: interleaved left, right; `block()` frames.
  virtual void Process(const float* in, float* out) = 0;
  virtual float rate() const = 0;
  virtual int block() const = 0;
};

inline float Clamp(float x, float lo, float hi) { return x < lo ? lo : (x > hi ? hi : x); }

inline int16_t ToShort(float x) { return static_cast<int16_t>(Clamp(x * 32767.0f, -32767.0f, 32767.0f)); }

Unit* CreateClouds();
Unit* CreateWarps();

#endif
