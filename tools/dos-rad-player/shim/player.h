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
class binistream {
public:
  const uint8_t *data; unsigned long size;
  void readString(char *d, unsigned long n) { memcpy(d, data, n < size ? n : size); }
};
class CFileProvider {
public:
  binistream *file;
  binistream *open(const std::string &) const { return file; }
  void close(binistream *) const {}
  bool extension(const std::string &, const std::string &) const { return true; }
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
};
