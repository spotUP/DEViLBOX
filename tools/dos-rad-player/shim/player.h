// The AdPlug CPlayer / Copl / CFileProvider interface, cut to what a vendored player calls, over one in-memory file.
#pragma once
#include <string>
class Copl {
public:
  int currChip = 0;
  virtual void write(int reg, int val) = 0;
  virtual void setchip(int n) { currChip = n; }
  virtual int getchip() { return currChip; }
  virtual void init() = 0;
};
#ifdef ADL
struct binio { enum Offset { Set, Add, End }; enum Flag { BigEndian = 1, FloatIEEE = 2 }; enum FType { Single = 1 }; };
#endif
class binistream {
public:
  const uint8_t *data; unsigned long size;
#ifdef ADL
  unsigned long at = 0;
  bool big = false, past = false;
  // As binio's file stream: 0xFF past the end; multi-byte integers are little-endian unless BigEndian is set.
  int getByte() { if (at < size) return data[at++]; past = true; return 0xFF; }
  unsigned long readInt(unsigned int n) { unsigned long v = 0; for (unsigned int i = 0; i < n; i++) v |= (unsigned long)getByte() << (8 * (big ? n - 1 - i : i)); return v; }
  void seek(long p, binio::Offset o = binio::Set) { at = p + (o == binio::Add ? at : o == binio::End ? size : 0); past = false; }
  void setFlag(binio::Flag f, bool on = true) { if (f == binio::BigEndian) big = on; }
  bool eof() { return past; }
  int error() { bool e = past; past = false; return e; } // binio clears the error it reports
  float readFloat(binio::FType) { uint32_t v = readInt(4); float f; memcpy(&f, &v, 4); return f; }
  bool ateof() { return at >= size; }
  std::string readString(char delim = 0) {
    unsigned long from = at;
    while (at < size && data[at] != (uint8_t)delim) at++;
    std::string s((const char *)data + from, at - from);
    getByte();
    return s;
  }
  void ignore(unsigned long n = 1) { at += n; }
  long pos() { return at; }
  unsigned long readString(char *d, unsigned long n) { unsigned long from = at; for (; n && at < size; n--) *d++ = data[at++]; if (n) *d = 0; return at - from; }
#else
  void readString(char *d, unsigned long n) { memcpy(d, data, n < size ? n : size); }
#endif
};
class CFileProvider {
public:
  binistream *file;
#if defined(ADL) && !defined(TRACKERS) // adlplay3.exe has no room for it, and its songs need no second file
  binistream *bank = 0; // the second file of a .rol, .sci or .ksm song, with its instruments
  binistream *open(const std::string &name) const { return strcmp(name.c_str(), "tune.a2m") ? bank : file; }
#else
  binistream *open(const std::string &) const { return file; }
#endif
  void close(binistream *) const {}
#ifdef ADL
  const char *ext; // lower case, no dot, zero-terminated
  bool extension(const std::string &, const std::string &e) const { return !strncmp(ext, e.c_str() + 1, 4); }
#else
  bool extension(const std::string &, const std::string &) const { return true; }
#endif
  unsigned long filesize(binistream *f) const { return f->size; }
};
class CPlayer {
public:
  Copl *opl;
  CPlayer(Copl *o) : opl(o) {}
  virtual ~CPlayer() {}
  virtual bool load(const std::string &filename, const CFileProvider &fp) = 0;
  virtual bool update() = 0;
  virtual void rewind(int subsong = -1) = 0;
  virtual float getrefresh() = 0;
  virtual std::string gettype() = 0;
  virtual std::string gettitle() { return std::string(); }
  virtual std::string getauthor() { return std::string(); }
  virtual std::string getdesc() { return std::string(); }
  virtual unsigned int getpatterns() { return 0; }
  virtual unsigned int getpattern() { return 0; }
  virtual unsigned int getorders() { return 0; }
  virtual unsigned int getorder() { return 0; }
  virtual unsigned int getrow() { return 0; }
  virtual unsigned int getspeed() { return 0; }
  virtual unsigned int getsubsongs() { return 1; }
  virtual unsigned int getsubsong() { return 0; }
  virtual unsigned int getinstruments() { return 0; }
  virtual std::string getinstrument(unsigned int) { return std::string(); }
#ifdef ADL
protected:
  static const unsigned short note_table[12];
  static const unsigned char op_table[9];
#endif
};
#ifdef ADL
// From the vendored player.cpp.
const unsigned short CPlayer::note_table[12] =
  {363, 385, 408, 432, 458, 485, 514, 544, 577, 611, 647, 686};
const unsigned char CPlayer::op_table[9] =
  {0x00, 0x01, 0x02, 0x08, 0x09, 0x0a, 0x10, 0x11, 0x12};
#endif
