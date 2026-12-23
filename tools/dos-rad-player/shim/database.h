// AdPlug's song database is a separate download; the app has none either, so imf.cpp picks its rate by the file extension.
#pragma once
struct CAdPlugDatabase {
  struct CRecord { enum RecordType { ClockSpeed }; RecordType type; };
  struct CKey { CKey(binistream &) {} };
  CRecord *search(const CKey &) { return 0; }
};
struct CClockRecord : CAdPlugDatabase::CRecord { float clock; };
static CAdPlugDatabase *const db = 0;
