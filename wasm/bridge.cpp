/**
 * Furnace Web - C bridge between the Furnace engine and JavaScript.
 * Copyright (C) 2021-2025 tildearrow and contributors (Furnace engine).
 *
 * This program is free software; you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation; either version 2 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 */

#include <emscripten.h>
#include <cstdio>
#include <cstring>
#include <cmath>
#include <string>
#include <vector>
#include "ta-log.h"
#include "ta-utils.h"
#include "engine/engine.h"
#include "engine/safeWriter.h"

#define FW_MAX_FRAMES 8192

DivEngine e;

static bool fwReady=false;
static float fwOutL[FW_MAX_FRAMES];
static float fwOutR[FW_MAX_FRAMES];
static float* fwOut[2]={fwOutL,fwOutR};
static std::string fwStr;
static short* fwPatBuf=NULL;
static size_t fwPatBufLen=0;

void reportError(String what) {
  logE("%s",what);
}

static void jsonStr(std::string& out, const std::string& s) {
  out+='"';
  for (unsigned char c: s) {
    switch (c) {
      case '"': out+="\\\""; break;
      case '\\': out+="\\\\"; break;
      case '\n': out+="\\n"; break;
      case '\r': out+="\\r"; break;
      case '\t': out+="\\t"; break;
      default:
        if (c<0x20) {
          char buf[8];
          snprintf(buf,8,"\\u%.4x",c);
          out+=buf;
        } else {
          out+=(char)c;
        }
        break;
    }
  }
  out+='"';
}

static void jsonKV(std::string& out, const char* key, const std::string& val, bool comma=true) {
  out+='"'; out+=key; out+="\":";
  jsonStr(out,val);
  if (comma) out+=',';
}

static void jsonKV(std::string& out, const char* key, double val, bool comma=true) {
  char buf[64];
  if (std::isfinite(val)) {
    snprintf(buf,64,"%.10g",val);
  } else {
    snprintf(buf,64,"0");
  }
  out+='"'; out+=key; out+="\":"; out+=buf;
  if (comma) out+=',';
}

extern "C" {

EMSCRIPTEN_KEEPALIVE int fw_init(int rate) {
  if (fwReady) return 1;
  initLog(stdout);
  logLevel=LOGLEVEL_WARN;
  e.prePreInit();
  e.setConf("audioRate",rate);
  e.setConf("audioBufSize",1024);
  e.setConf("audioChans",2);
  e.setConf("renderPoolThreads",0);
  e.preInit(true);
  e.setAudio(DIV_AUDIO_DUMMY);
  if (!e.init()) return 0;
  e.setLoops(-1);
  fwReady=true;
  return 1;
}

EMSCRIPTEN_KEEPALIVE const char* fw_version() {
  return DIV_VERSION;
}

// takes a copy of data. returns 1 on success.
EMSCRIPTEN_KEEPALIVE int fw_load(const unsigned char* data, int len, const char* name) {
  if (!fwReady || len<1) return 0;
  e.stop();
  // the engine takes ownership of the buffer and frees it with delete[]
  unsigned char* file=new unsigned char[len];
  memcpy(file,data,len);
  if (!e.load(file,(size_t)len,name)) return 0;
  e.setLoops(-1);
  return 1;
}

// new empty song. kind: 0 = YM2608 (OPNA), 1 = YM2203 (OPN), 2 / 3 = the same two with extended
// channel 3 (its four operators as separate channels). all at the PC-88 / PC-98 clock.
// it gets one FM instrument so notes can be entered straight away.
EMSCRIPTEN_KEEPALIVE int fw_new(int kind) {
  if (!fwReady) return 0;
  e.stop();
  // idN is the chip's id in .fur files; flags are base64 of "clockSel=1\n" / "clockSel=4\n"
  const char* desc;
  const char* name;
  switch (kind) {
    case 1:
      desc="id0=141\nvol0=1.0\npan0=0.0\nfr0=0.0\nflags0=Y2xvY2tTZWw9NAo=\n";
      name="NEC PC-98 (with PC-9801-26/K)";
      break;
    case 2:
      desc="id0=183\nvol0=1.0\npan0=0.0\nfr0=0.0\nflags0=Y2xvY2tTZWw9MQo=\n";
      name="NEC PC-98 (with PC-9801-86; extended channel 3)";
      break;
    case 3:
      desc="id0=182\nvol0=1.0\npan0=0.0\nfr0=0.0\nflags0=Y2xvY2tTZWw9NAo=\n";
      name="NEC PC-98 (with PC-9801-26/K; extended channel 3)";
      break;
    default:
      desc="id0=142\nvol0=1.0\npan0=0.0\nfr0=0.0\nflags0=Y2xvY2tTZWw9MQo=\n";
      name="NEC PC-98 (with PC-9801-86)";
      break;
  }
  e.createNew(desc,name,false);
  e.setLoops(-1);
  int ins=e.addInstrument(0,DIV_INS_FM);
  if (ins>=0) e.song.ins[ins]->name="FM 1";
  return 1;
}

// ---- instruments from another song ----
// the engine holds one song, so to read another one this song is saved, the other loaded, its
// instruments copied to a stash, and this song loaded back. the caller then takes what it wants.

static std::vector<DivInstrument*> fwStash;

static void fwStashClear() {
  for (DivInstrument* i: fwStash) delete i;
  fwStash.clear();
}

// same settings, whatever the name
static bool fwSameIns(DivInstrument* a, DivInstrument* b) {
  return memcmp((DivInstrumentPOD*)a,(DivInstrumentPOD*)b,sizeof(DivInstrumentPOD))==0;
}

// reads the instruments of another song (.fur and whatever else the engine loads) into the stash.
// returns how many, -1 when the file could not be read (see fw_last_error).
EMSCRIPTEN_KEEPALIVE int fw_ins_stash(const unsigned char* data, int len, const char* name) {
  if (!fwReady || len<1) return -1;
  fwStashClear();
  e.stop();
  SafeWriter* mine=e.saveFur();
  if (mine==NULL) return -1;
  size_t mineLen=mine->size();
  unsigned char* mineBuf=new unsigned char[mineLen];
  memcpy(mineBuf,mine->getFinalBuf(),mineLen);
  mine->finish();
  delete mine;
  int subSong=(int)e.getCurrentSubSong();

  unsigned char* other=new unsigned char[len];
  memcpy(other,data,len);
  if (!e.load(other,(size_t)len,name)) {
    // a failed load leaves the song as it was
    delete[] mineBuf;
    return -1;
  }
  for (DivInstrument* i: e.song.ins) {
    // a fresh instrument has zeroed padding, which keeps fwSameIns exact
    DivInstrument* copy=new DivInstrument;
    memcpy((void*)(DivInstrumentPOD*)copy,(void*)(DivInstrumentPOD*)i,sizeof(DivInstrumentPOD));
    copy->name=i->name;
    fwStash.push_back(copy);
  }

  // the engine takes ownership of mineBuf
  if (!e.load(mineBuf,mineLen,"song.fur")) {
    fwStashClear();
    return -1;
  }
  e.setLoops(-1);
  e.changeSongP(subSong);
  return (int)fwStash.size();
}

// the stash as JSON: [{name,type,dup}]. dup: the song, or an earlier entry, has the same settings.
EMSCRIPTEN_KEEPALIVE const char* fw_ins_stash_list() {
  std::string& o=fwStr;
  o="[";
  for (size_t i=0; i<fwStash.size(); i++) {
    bool dup=false;
    for (DivInstrument* j: e.song.ins) if (fwSameIns(fwStash[i],j)) { dup=true; break; }
    for (size_t j=0; j<i && !dup; j++) if (fwSameIns(fwStash[i],fwStash[j])) dup=true;
    if (i) o+=',';
    o+='{';
    jsonKV(o,"name",fwStash[i]->name);
    jsonKV(o,"type",(double)fwStash[i]->type);
    jsonKV(o,"dup",dup?1.0:0.0,false);
    o+='}';
  }
  o+="]";
  return o.c_str();
}

// adds a copy of a stashed instrument to the song. returns its index, -1 when the song is full.
EMSCRIPTEN_KEEPALIVE int fw_ins_stash_take(int index) {
  if (!fwReady || index<0 || index>=(int)fwStash.size()) return -1;
  DivInstrument* copy=new DivInstrument;
  memcpy((void*)(DivInstrumentPOD*)copy,(void*)(DivInstrumentPOD*)fwStash[index],sizeof(DivInstrumentPOD));
  copy->name=fwStash[index]->name;
  // addInstrumentPtr frees the instrument when the song is full
  int len=e.addInstrumentPtr(copy);
  return len<0?-1:len-1;
}

EMSCRIPTEN_KEEPALIVE void fw_ins_stash_clear() {
  fwStashClear();
}

// adds an instrument of a type. returns its index, -1 when the song is full.
EMSCRIPTEN_KEEPALIVE int fw_ins_add(int type) {
  if (!fwReady || type<0 || type>=DIV_INS_MAX) return -1;
  int index=e.addInstrument(-1,(DivInstrumentType)type);
  if (index<0) return -1;
  e.lockEngine([index,type]() { e.song.ins[index]->type=(DivInstrumentType)type; });
  e.notifyInsChange(index);
  return index;
}

// what an effect does on a channel, as the engine words it ("E5xx: Set pitch (80: center)"). empty when it does nothing there.
EMSCRIPTEN_KEEPALIVE const char* fw_effect_desc(int effect, int chan) {
  if (!fwReady || chan<0 || chan>=e.getTotalChannelCount()) return "";
  const char* d=e.getEffectDesc((unsigned char)effect,chan,false);
  return d==NULL?"":d;
}

EMSCRIPTEN_KEEPALIVE const char* fw_last_error() {
  fwStr=e.getLastError();
  return fwStr.c_str();
}

EMSCRIPTEN_KEEPALIVE const char* fw_warnings() {
  fwStr=e.getWarnings();
  return fwStr.c_str();
}

EMSCRIPTEN_KEEPALIVE const char* fw_song_info() {
  std::string& o=fwStr;
  o="{";
  jsonKV(o,"name",e.song.name);
  jsonKV(o,"author",e.song.author);
  jsonKV(o,"systemName",e.song.systemName);
  jsonKV(o,"category",e.song.category);
  jsonKV(o,"notes",e.song.notes);
  jsonKV(o,"version",(double)e.song.version);
  jsonKV(o,"curSubSong",(double)e.getCurrentSubSong());
  jsonKV(o,"instruments",(double)e.song.ins.size());
  jsonKV(o,"wavetables",(double)e.song.wave.size());
  jsonKV(o,"samples",(double)e.song.sample.size());

  // sample memory of the first chip that has one (the ADPCM-B RAM of a YM2608)
  double memUsed=0, memCap=0;
  for (int i=0; i<e.song.systemLen; i++) {
    DivDispatch* d=e.getDispatch(i);
    if (d==NULL || d->getSampleMemCapacity(0)<1) continue;
    memUsed=(double)d->getSampleMemUsage(0);
    memCap=(double)d->getSampleMemCapacity(0);
    break;
  }
  jsonKV(o,"sampleMemUsed",memUsed);
  jsonKV(o,"sampleMemCap",memCap);
  o+="\"sampleList\":[";
  for (size_t i=0; i<e.song.sample.size(); i++) {
    DivSample* smp=e.song.sample[i];
    if (i) o+=',';
    o+='{';
    jsonKV(o,"name",smp->name);
    jsonKV(o,"rate",(double)smp->centerRate);
    jsonKV(o,"len",(double)smp->samples);
    jsonKV(o,"depth",(double)smp->depth);
    jsonKV(o,"loop",(double)(smp->loop?1:0),false);
    o+='}';
  }
  o+="],";

  o+="\"instrumentList\":[";
  for (size_t i=0; i<e.song.ins.size(); i++) {
    if (i) o+=',';
    o+='{';
    jsonKV(o,"name",e.song.ins[i]->name);
    jsonKV(o,"type",(double)e.song.ins[i]->type,false);
    o+='}';
  }
  o+="],";

  o+="\"chips\":[";
  for (int i=0; i<e.song.systemLen; i++) {
    if (i) o+=',';
    o+='{';
    jsonKV(o,"name",e.getSystemName(e.song.system[i]));
    jsonKV(o,"vol",(double)e.song.systemVol[i]);
    jsonKV(o,"pan",(double)e.song.systemPan[i]);
    jsonKV(o,"panFR",(double)e.song.systemPanFR[i]);
    jsonKV(o,"flags",e.song.systemFlags[i].toString());
    jsonKV(o,"channels",(double)e.getChannelCount(e.song.system[i]),false);
    o+='}';
  }
  o+="],";

  int chans=e.getTotalChannelCount();
  o+="\"channels\":[";
  for (int i=0; i<chans; i++) {
    if (i) o+=',';
    o+='{';
    jsonKV(o,"name",e.getChannelName(i));
    jsonKV(o,"shortName",e.getChannelShortName(i));
    jsonKV(o,"chip",(double)e.dispatchOfChan[i]);
    jsonKV(o,"effectCols",(double)e.curPat[i].effectCols);
    jsonKV(o,"maxVol",(double)e.getMaxVolumeChan(i));
    jsonKV(o,"muted",(double)(e.isChannelMuted(i)?1:0),false);
    o+='}';
  }
  o+="],";

  o+="\"subsongs\":[";
  for (size_t i=0; i<e.song.subsong.size(); i++) {
    DivSubSong* s=e.song.subsong[i];
    if (i) o+=',';
    o+='{';
    jsonKV(o,"name",s->name);
    jsonKV(o,"patLen",(double)s->patLen);
    jsonKV(o,"ordersLen",(double)s->ordersLen);
    jsonKV(o,"hz",(double)s->hz);
    jsonKV(o,"hilightA",(double)s->hilightA);
    jsonKV(o,"hilightB",(double)s->hilightB);
    o+="\"speeds\":[";
    for (int j=0; j<s->speeds.len && j<16; j++) {
      if (j) o+=',';
      o+=std::to_string((int)s->speeds.val[j]);
    }
    o+="]}";
  }
  o+="]}";
  return o.c_str();
}

/**
 * pattern data of one order, for all channels.
 * layout: for each row, for each channel: 4+effectCols*2 shorts
 * (note, octave, instrument, volume, [effect, value]...).
 * returns pointer to an int16 buffer, or NULL.
 */
EMSCRIPTEN_KEEPALIVE const short* fw_order_data(int order) {
  if (!fwReady || e.curSubSong==NULL) return NULL;
  DivSubSong* s=e.curSubSong;
  if (order<0 || order>=s->ordersLen) return NULL;
  int chans=e.getTotalChannelCount();
  size_t rowLen=0;
  for (int i=0; i<chans; i++) rowLen+=4+s->pat[i].effectCols*2;
  size_t need=rowLen*s->patLen;
  if (need>fwPatBufLen) {
    delete[] fwPatBuf;
    fwPatBuf=new short[need];
    fwPatBufLen=need;
  }
  short* p=fwPatBuf;
  for (int i=0; i<chans; i++) {
    DivPattern* pat=s->pat[i].getPattern(s->orders.ord[i][order],false);
    int cols=4+s->pat[i].effectCols*2;
    size_t off=0;
    for (int k=0; k<i; k++) off+=4+s->pat[k].effectCols*2;
    for (int row=0; row<s->patLen; row++) {
      memcpy(p+row*rowLen+off,pat->data[row],cols*sizeof(short));
    }
  }
  return fwPatBuf;
}

// pattern index used by a channel at an order
EMSCRIPTEN_KEEPALIVE int fw_order_pattern(int chan, int order) {
  if (!fwReady || e.curSubSong==NULL) return -1;
  if (chan<0 || chan>=e.getTotalChannelCount()) return -1;
  if (order<0 || order>=e.curSubSong->ordersLen) return -1;
  return e.curSubSong->orders.ord[chan][order];
}

EMSCRIPTEN_KEEPALIVE void fw_play() {
  if (fwReady) e.play();
}

EMSCRIPTEN_KEEPALIVE void fw_stop() {
  if (fwReady) e.stop();
}

EMSCRIPTEN_KEEPALIVE int fw_is_playing() {
  return (fwReady && e.isPlaying())?1:0;
}

EMSCRIPTEN_KEEPALIVE void fw_set_order(int order) {
  if (!fwReady || e.curSubSong==NULL) return;
  if (order<0) order=0;
  if (order>=e.curSubSong->ordersLen) order=e.curSubSong->ordersLen-1;
  e.setOrder(order);
}

EMSCRIPTEN_KEEPALIVE void fw_set_subsong(int index) {
  if (!fwReady) return;
  if (index<0 || index>=(int)e.song.subsong.size()) return;
  e.stop();
  e.changeSongP(index);
}

EMSCRIPTEN_KEEPALIVE void fw_mute(int chan, int mute) {
  if (!fwReady) return;
  if (chan<0 || chan>=e.getTotalChannelCount()) return;
  e.muteChannel(chan,mute);
}

EMSCRIPTEN_KEEPALIVE int fw_get_order() {
  return fwReady?e.getOrder():0;
}

EMSCRIPTEN_KEEPALIVE int fw_get_row() {
  return fwReady?e.getRow():0;
}

// render frames into the output buffers. returns number of frames rendered.
EMSCRIPTEN_KEEPALIVE int fw_render(int frames) {
  if (!fwReady) return 0;
  if (frames>FW_MAX_FRAMES) frames=FW_MAX_FRAMES;
  if (frames<1) return 0;
  e.nextBuf(NULL,fwOut,0,2,frames);
  return frames;
}

EMSCRIPTEN_KEEPALIVE float* fw_out(int chan) {
  return fwOut[chan&1];
}

// register pool of a chip (8-bit registers only). size via fw_reg_pool_size.
static int fwRegSize=0;
EMSCRIPTEN_KEEPALIVE unsigned char* fw_reg_pool(int sys) {
  fwRegSize=0;
  if (!fwReady) return NULL;
  if (sys<0 || sys>=e.song.systemLen) return NULL;
  int size=0;
  int depth=8;
  unsigned char* pool=e.getRegisterPool(sys,size,depth);
  if (pool==NULL || depth!=8) return NULL;
  fwRegSize=size;
  return pool;
}

EMSCRIPTEN_KEEPALIVE int fw_reg_pool_size() {
  return fwRegSize;
}

// peak level (0-32767) of the last few samples of a channel's oscilloscope buffer
EMSCRIPTEN_KEEPALIVE int fw_chan_peak(int chan) {
  if (!fwReady) return 0;
  DivDispatchOscBuffer* buf=e.getOscBuffer(chan);
  if (buf==NULL) return 0;
  unsigned short pos=buf->needle>>16;
  int minV=32767;
  int maxV=-32768;
  for (int i=0; i<768; i++) {
    short v=buf->data[(unsigned short)(pos-1-i)];
    if (v==(short)0xfffe) continue;
    if (v<minV) minV=v;
    if (v>maxV) maxV=v;
  }
  if (maxV<minV) return 0;
  return (maxV-minV)>>1;
}

// ---- orders ----

static unsigned char* fwOrdBuf=NULL;
static size_t fwOrdBufLen=0;

// order matrix: ordersLen rows of `channels` pattern indexes
EMSCRIPTEN_KEEPALIVE const unsigned char* fw_orders() {
  if (!fwReady || e.curSubSong==NULL) return NULL;
  DivSubSong* s=e.curSubSong;
  int chans=e.getTotalChannelCount();
  size_t need=(size_t)chans*s->ordersLen;
  if (need<1) return NULL;
  if (need>fwOrdBufLen) {
    delete[] fwOrdBuf;
    fwOrdBuf=new unsigned char[need];
    fwOrdBufLen=need;
  }
  for (int o=0; o<s->ordersLen; o++) {
    for (int c=0; c<chans; c++) {
      fwOrdBuf[o*chans+c]=s->orders.ord[c][o];
    }
  }
  return fwOrdBuf;
}

// ---- instruments ----

static DivInstrument* fwIns(int index) {
  if (!fwReady || index<0 || index>=(int)e.song.ins.size()) return NULL;
  return e.song.ins[index];
}

#define FW_GLOBAL_MACROS 22
// operator macros: type = 32 + parameter (0-19, DIV_MACRO_OP_AM...) + operator*32
#define FW_OP_MACROS 20

// a macro of an instrument by type: general, or of an operator. NULL when there is no such type.
static DivInstrumentMacro* fwMacro(DivInstrument* ins, int type) {
  if (type>=0 && type<FW_GLOBAL_MACROS) return ins->std.macroByType((DivMacroType)type);
  if (type<32 || type>=160) return NULL;
  DivInstrumentSTD::OpMacro& m=ins->std.opMacros[(type-32)>>5];
  switch (type&31) {
    case 0: return &m.amMacro;
    case 1: return &m.arMacro;
    case 2: return &m.drMacro;
    case 3: return &m.multMacro;
    case 4: return &m.rrMacro;
    case 5: return &m.slMacro;
    case 6: return &m.tlMacro;
    case 7: return &m.dt2Macro;
    case 8: return &m.rsMacro;
    case 9: return &m.dtMacro;
    case 10: return &m.d2rMacro;
    case 11: return &m.ssgMacro;
    case 12: return &m.damMacro;
    case 13: return &m.dvbMacro;
    case 14: return &m.egtMacro;
    case 15: return &m.kslMacro;
    case 16: return &m.susMacro;
    case 17: return &m.vibMacro;
    case 18: return &m.wsMacro;
    case 19: return &m.ksrMacro;
  }
  return NULL;
}

static void jsonMacro(std::string& o, DivInstrumentMacro* m, int type) {
  o+='{';
  jsonKV(o,"type",(double)type);
  jsonKV(o,"len",(double)m->len);
  jsonKV(o,"loop",(double)m->loop);
  jsonKV(o,"rel",(double)m->rel);
  jsonKV(o,"speed",(double)m->speed);
  jsonKV(o,"delay",(double)m->delay);
  jsonKV(o,"mode",(double)m->mode);
  o+="\"val\":[";
  for (int i=0; i<m->len; i++) {
    if (i) o+=',';
    o+=std::to_string(m->val[i]);
  }
  o+="]}";
}

EMSCRIPTEN_KEEPALIVE const char* fw_ins_get(int index) {
  DivInstrument* ins=fwIns(index);
  std::string& o=fwStr;
  if (ins==NULL) {
    o="null";
    return o.c_str();
  }
  o="{";
  jsonKV(o,"index",(double)index);
  jsonKV(o,"name",ins->name);
  jsonKV(o,"type",(double)ins->type);
  o+="\"fm\":{";
  jsonKV(o,"alg",(double)ins->fm.alg);
  jsonKV(o,"fb",(double)ins->fm.fb);
  jsonKV(o,"fms",(double)ins->fm.fms);
  jsonKV(o,"ams",(double)ins->fm.ams);
  jsonKV(o,"fms2",(double)ins->fm.fms2);
  jsonKV(o,"ams2",(double)ins->fm.ams2);
  jsonKV(o,"ops",(double)ins->fm.ops);
  jsonKV(o,"opllPreset",(double)ins->fm.opllPreset);
  o+="\"op\":[";
  for (int i=0; i<4; i++) {
    DivInstrumentFM::Operator& op=ins->fm.op[i];
    if (i) o+=',';
    o+='{';
    jsonKV(o,"enable",(double)(op.enable?1:0));
    jsonKV(o,"am",(double)op.am);
    jsonKV(o,"ar",(double)op.ar);
    jsonKV(o,"dr",(double)op.dr);
    jsonKV(o,"mult",(double)op.mult);
    jsonKV(o,"rr",(double)op.rr);
    jsonKV(o,"sl",(double)op.sl);
    jsonKV(o,"tl",(double)op.tl);
    jsonKV(o,"dt2",(double)op.dt2);
    jsonKV(o,"rs",(double)op.rs);
    jsonKV(o,"dt",(double)op.dt);
    jsonKV(o,"d2r",(double)op.d2r);
    jsonKV(o,"ssgEnv",(double)op.ssgEnv);
    jsonKV(o,"ksl",(double)op.ksl);
    jsonKV(o,"sus",(double)op.sus);
    jsonKV(o,"vib",(double)op.vib);
    jsonKV(o,"ws",(double)op.ws);
    jsonKV(o,"ksr",(double)op.ksr,false);
    o+='}';
  }
  o+="]},";
  jsonKV(o,"sample",(double)ins->amiga.initSample);
  o+="\"macros\":[";
  for (int i=0; i<FW_GLOBAL_MACROS; i++) {
    if (i) o+=',';
    jsonMacro(o,ins->std.macroByType((DivMacroType)i),i);
  }
  for (int op=0; op<4; op++) {
    for (int i=0; i<FW_OP_MACROS; i++) {
      int type=32+i+(op<<5);
      DivInstrumentMacro* m=fwMacro(ins,type);
      if (m==NULL) continue;
      o+=',';
      jsonMacro(o,m,type);
    }
  }
  o+="]}";
  return o.c_str();
}

// op: -1 for global FM parameters, 0-3 for operators. returns 1 if the parameter exists.
EMSCRIPTEN_KEEPALIVE int fw_ins_set_param(int index, int opIndex, const char* name, int value) {
  DivInstrument* ins=fwIns(index);
  if (ins==NULL || name==NULL) return 0;
  if (opIndex<0 && !strcmp(name,"sample")) {
    // the sample a sample instrument (ADPCM-B...) plays. -1 = none.
    if (value<-1 || value>=(int)e.song.sample.size()) value=-1;
    e.lockEngine([ins,value]() { ins->amiga.initSample=value; });
    e.notifyInsChange(index);
    return 1;
  }
  if (value<0) value=0;
  if (value>255) value=255;
  unsigned char* target=NULL;
  if (opIndex<0) {
    DivInstrumentFM& fm=ins->fm;
    if (!strcmp(name,"alg")) target=&fm.alg;
    else if (!strcmp(name,"fb")) target=&fm.fb;
    else if (!strcmp(name,"fms")) target=&fm.fms;
    else if (!strcmp(name,"ams")) target=&fm.ams;
    else if (!strcmp(name,"fms2")) target=&fm.fms2;
    else if (!strcmp(name,"ams2")) target=&fm.ams2;
    else if (!strcmp(name,"opllPreset")) target=&fm.opllPreset;
  } else if (opIndex<4) {
    DivInstrumentFM::Operator& op=ins->fm.op[opIndex];
    if (!strcmp(name,"enable")) {
      e.lockEngine([&op,value]() { op.enable=value; });
      e.notifyInsChange(index);
      return 1;
    }
    if (!strcmp(name,"am")) target=&op.am;
    else if (!strcmp(name,"ar")) target=&op.ar;
    else if (!strcmp(name,"dr")) target=&op.dr;
    else if (!strcmp(name,"mult")) target=&op.mult;
    else if (!strcmp(name,"rr")) target=&op.rr;
    else if (!strcmp(name,"sl")) target=&op.sl;
    else if (!strcmp(name,"tl")) target=&op.tl;
    else if (!strcmp(name,"dt2")) target=&op.dt2;
    else if (!strcmp(name,"rs")) target=&op.rs;
    else if (!strcmp(name,"dt")) target=&op.dt;
    else if (!strcmp(name,"d2r")) target=&op.d2r;
    else if (!strcmp(name,"ssgEnv")) target=&op.ssgEnv;
    else if (!strcmp(name,"ksl")) target=&op.ksl;
    else if (!strcmp(name,"sus")) target=&op.sus;
    else if (!strcmp(name,"vib")) target=&op.vib;
    else if (!strcmp(name,"ws")) target=&op.ws;
    else if (!strcmp(name,"ksr")) target=&op.ksr;
  }
  if (target==NULL) return 0;
  e.lockEngine([target,value]() { *target=value; });
  e.notifyInsChange(index);
  return 1;
}

// replace the contents of a macro (global, or of an operator: see FW_OP_MACROS). loop/rel: 255 = none.
EMSCRIPTEN_KEEPALIVE int fw_ins_set_macro(int index, int type, int len, int loop, int rel, int speed, const int* values) {
  DivInstrument* ins=fwIns(index);
  if (ins==NULL) return 0;
  DivInstrumentMacro* m=fwMacro(ins,type);
  if (m==NULL) return 0;
  if (len<0) len=0;
  if (len>255) len=255;
  if (speed<1) speed=1;
  if (speed>255) speed=255;
  e.lockEngine([m,len,loop,rel,speed,values]() {
    for (int i=0; i<len; i++) m->val[i]=values[i];
    m->len=len;
    m->loop=(loop>=0 && loop<len)?loop:255;
    m->rel=(rel>=0 && rel<len)?rel:255;
    m->speed=speed;
  });
  e.notifyInsChange(index);
  return 1;
}

EMSCRIPTEN_KEEPALIVE int fw_ins_set_name(int index, const char* name) {
  DivInstrument* ins=fwIns(index);
  if (ins==NULL || name==NULL) return 0;
  ins->name=name;
  return 1;
}

// ---- samples ----
// a sample is kept as 16-bit PCM; the engine encodes it for the chip (ADPCM-B on a YM2608).

static DivSample* fwSample(int index) {
  if (!fwReady || index<0 || index>=(int)e.song.sample.size()) return NULL;
  return e.song.sample[index];
}

// adds a mono 16-bit sample. rate: its sample rate, played back as is at C-4.
// returns its index, -1 when the song is full or there is no memory.
EMSCRIPTEN_KEEPALIVE int fw_sample_add(const short* pcm, int frames, int rate, const char* name) {
  if (!fwReady || pcm==NULL || frames<1 || frames>16777215 || rate<1) return -1;
  DivSample* smp=new DivSample;
  smp->depth=DIV_SAMPLE_DEPTH_16BIT;
  if (!smp->init((unsigned int)frames)) {
    delete smp;
    return -1;
  }
  memcpy(smp->data16,pcm,(size_t)frames*sizeof(short));
  smp->rate=rate;
  smp->centerRate=rate;
  smp->name=(name!=NULL)?name:"";
  // addSamplePtr frees the sample when the song is full, and renders all samples
  return e.addSamplePtr(smp);
}

EMSCRIPTEN_KEEPALIVE int fw_sample_del(int index) {
  if (fwSample(index)==NULL) return 0;
  e.delSample(index);
  return 1;
}

// name: NULL keeps it. rate: 0 or less keeps it. loop: 0 off, 1 on (the whole sample), -1 keeps it.
EMSCRIPTEN_KEEPALIVE int fw_sample_set(int index, const char* name, int rate, int loop) {
  DivSample* smp=fwSample(index);
  if (smp==NULL) return 0;
  if (name!=NULL) smp->name=name;
  if (rate<=0 && loop<0) return 1;
  e.lockEngine([smp,rate,loop]() {
    if (rate>0) {
      smp->rate=rate;
      smp->centerRate=rate;
    }
    if (loop>=0) {
      smp->loop=(loop!=0);
      smp->loopStart=loop?0:-1;
      smp->loopEnd=loop?(int)smp->samples:-1;
    }
  });
  e.renderSamples(index);
  return 1;
}

// plays a sample as it is, past the chip. index -1 stops. returns how long it lasts, in ms.
EMSCRIPTEN_KEEPALIVE int fw_sample_preview(int index) {
  if (!fwReady) return 0;
  DivSample* smp=fwSample(index);
  if (smp==NULL) {
    e.stopSamplePreview();
    return 0;
  }
  e.previewSample(index);
  int rate=smp->centerRate>0?smp->centerRate:8363;
  return (int)(((double)smp->samples*1000.0)/(double)rate);
}

// ---- note preview ----

EMSCRIPTEN_KEEPALIVE int fw_note_on(int ins, int note) {
  if (fwIns(ins)==NULL) return 0;
  return e.autoNoteOn(-1,ins,note)?1:0;
}

EMSCRIPTEN_KEEPALIVE void fw_note_off(int note) {
  if (!fwReady) return;
  e.autoNoteOff(-1,note);
}

EMSCRIPTEN_KEEPALIVE void fw_note_off_all() {
  if (!fwReady) return;
  e.autoNoteOffAll();
}

// ---- save ----

static SafeWriter* fwSaved=NULL;

// serializes the song as .fur. returns the size, 0 on failure. data at fw_save_data().
EMSCRIPTEN_KEEPALIVE int fw_save() {
  if (!fwReady) return 0;
  if (fwSaved!=NULL) {
    fwSaved->finish();
    delete fwSaved;
    fwSaved=NULL;
  }
  fwSaved=e.saveFur();
  if (fwSaved==NULL) return 0;
  return (int)fwSaved->size();
}

EMSCRIPTEN_KEEPALIVE const unsigned char* fw_save_data() {
  return fwSaved?fwSaved->getFinalBuf():NULL;
}

// ---- pattern editing ----

// col: 0 note, 1 octave, 2 instrument, 3 volume, 4+ effect/value pairs
EMSCRIPTEN_KEEPALIVE int fw_pat_set(int order, int chan, int row, int col, int value) {
  if (!fwReady || e.curSubSong==NULL) return 0;
  DivSubSong* s=e.curSubSong;
  if (order<0 || order>=s->ordersLen) return 0;
  if (chan<0 || chan>=e.getTotalChannelCount()) return 0;
  if (row<0 || row>=s->patLen) return 0;
  if (col<0 || col>=4+s->pat[chan].effectCols*2) return 0;
  e.lockEngine([s,order,chan,row,col,value]() {
    DivPattern* pat=s->pat[chan].getPattern(s->orders.ord[chan][order],true);
    pat->data[row][col]=(short)value;
  });
  return 1;
}

// ---- song set-up ----

// which: 0 song name, 1 author
EMSCRIPTEN_KEEPALIVE int fw_song_set_text(int which, const char* text) {
  if (!fwReady || text==NULL) return 0;
  std::string v=text;
  e.lockEngine([which,v]() {
    if (which==0) e.song.name=v;
    else if (which==1) e.song.author=v;
  });
  return which==0 || which==1;
}

// speed: ticks per row. hz: ticks per second. hiA / hiB: rows per beat and per bar (row colours).
EMSCRIPTEN_KEEPALIVE int fw_song_set_timing(int speed, float hz, int patLen, int hiA, int hiB) {
  if (!fwReady || e.curSubSong==NULL) return 0;
  if (speed<1 || speed>255 || hz<1.0f || hz>999.0f || patLen<1 || patLen>DIV_MAX_ROWS) return 0;
  e.stop();
  DivSubSong* s=e.curSubSong;
  e.lockEngine([s,speed,hz,patLen,hiA,hiB]() {
    s->speeds.len=1;
    s->speeds.val[0]=(unsigned char)speed;
    s->hz=hz;
    s->patLen=patLen;
    s->hilightA=(unsigned char)hiA;
    s->hilightB=(unsigned char)hiB;
  });
  return 1;
}

// number of orders. new orders play pattern 0 on every channel until fw_order_set.
EMSCRIPTEN_KEEPALIVE int fw_orders_set_len(int len) {
  if (!fwReady || e.curSubSong==NULL || len<1 || len>DIV_MAX_PATTERNS) return 0;
  e.stop();
  DivSubSong* s=e.curSubSong;
  int chans=e.getTotalChannelCount();
  e.lockEngine([s,len,chans]() {
    for (int o=s->ordersLen; o<len; o++) {
      for (int c=0; c<chans; c++) s->orders.ord[c][o]=0;
    }
    s->ordersLen=len;
  });
  return 1;
}

// which pattern a channel plays at an order
EMSCRIPTEN_KEEPALIVE int fw_order_set(int chan, int order, int pattern) {
  if (!fwReady || e.curSubSong==NULL) return 0;
  DivSubSong* s=e.curSubSong;
  if (chan<0 || chan>=e.getTotalChannelCount() || order<0 || order>=s->ordersLen) return 0;
  if (pattern<0 || pattern>=DIV_MAX_PATTERNS) return 0;
  e.lockEngine([s,chan,order,pattern]() { s->orders.ord[chan][order]=(unsigned char)pattern; });
  return 1;
}

// edits the order list at pos. op: 0 new order after pos with unused patterns, 1 repeat pos after it
// (same patterns), 2 copy pos after it into new patterns, 3 remove pos, 4 move pos up, 5 move pos down.
// returns the order to show afterwards, -1 when nothing changed.
EMSCRIPTEN_KEEPALIVE int fw_order_op(int op, int pos) {
  if (!fwReady || e.curSubSong==NULL) return -1;
  DivSubSong* s=e.curSubSong;
  if (pos<0 || pos>=s->ordersLen) return -1;
  e.stop();
  int before=s->ordersLen;
  switch (op) {
    case 0: e.addOrder(pos,false,false); break;
    case 1: e.addOrder(pos,true,false); break;
    case 2: {
      // the engine's own deep clone takes any pattern without data, also ones other orders use.
      // here every channel gets a pattern number no order uses yet.
      if (s->ordersLen>=(DIV_MAX_PATTERNS-1)) return -1;
      int chans=e.getTotalChannelCount();
      e.lockEngine([s,pos,chans]() {
        for (int c=0; c<chans; c++) {
          bool used[DIV_MAX_PATTERNS];
          memset(used,0,sizeof(used));
          for (int o=0; o<s->ordersLen; o++) used[s->orders.ord[c][o]]=true;
          int from=s->orders.ord[c][pos];
          int to=from;
          for (int j=0; j<DIV_MAX_PATTERNS; j++) if (!used[j]) { to=j; break; }
          if (to!=from) {
            DivPattern* src=s->pat[c].getPattern(from,false);
            DivPattern* dst=s->pat[c].getPattern(to,true);
            memcpy(dst->data,src->data,sizeof(dst->data));
          }
          for (int o=s->ordersLen; o>pos+1; o--) s->orders.ord[c][o]=s->orders.ord[c][o-1];
          s->orders.ord[c][pos+1]=(unsigned char)to;
        }
        s->ordersLen++;
      });
      break;
    }
    case 3:
      e.deleteOrder(pos);
      if (s->ordersLen==before) return -1;
      return pos>=s->ordersLen?s->ordersLen-1:pos;
    case 4: {
      if (pos<1) return -1;
      int p=pos;
      e.moveOrderUp(p);
      return pos-1;
    }
    case 5: {
      if (pos>=s->ordersLen-1) return -1;
      int p=pos;
      e.moveOrderDown(p);
      return pos+1;
    }
    default: return -1;
  }
  if (s->ordersLen==before) return -1;
  return pos+1;
}

// groove: the speeds rows cycle through, 1 to 16 of them
EMSCRIPTEN_KEEPALIVE int fw_song_set_speeds(const int* vals, int len) {
  if (!fwReady || e.curSubSong==NULL || vals==NULL || len<1 || len>16) return 0;
  for (int i=0; i<len; i++) if (vals[i]<1 || vals[i]>255) return 0;
  e.stop();
  DivSubSong* s=e.curSubSong;
  e.lockEngine([s,vals,len]() {
    s->speeds.len=(unsigned char)len;
    for (int i=0; i<len; i++) s->speeds.val[i]=(unsigned char)vals[i];
  });
  return 1;
}

// puts back an order list: len orders, laid out like fw_orders() (order by order, a byte per channel)
EMSCRIPTEN_KEEPALIVE int fw_orders_restore(const unsigned char* data, int len) {
  if (!fwReady || e.curSubSong==NULL || data==NULL || len<1 || len>DIV_MAX_PATTERNS) return 0;
  e.stop();
  DivSubSong* s=e.curSubSong;
  int chans=e.getTotalChannelCount();
  e.lockEngine([s,data,len,chans]() {
    for (int o=0; o<len; o++) {
      for (int c=0; c<chans; c++) s->orders.ord[c][o]=data[o*chans+c];
    }
    s->ordersLen=len;
  });
  return 1;
}

// ---- subsongs ----

// adds an empty subsong and switches to it. returns its index, -1 when there are too many.
EMSCRIPTEN_KEEPALIVE int fw_subsong_add() {
  if (!fwReady) return -1;
  e.stop();
  int index=e.addSubSong();
  if (index<0) return -1;
  e.changeSongP(index);
  return index;
}

// removes a subsong (never the last one). the engine switches to the first.
EMSCRIPTEN_KEEPALIVE int fw_subsong_remove(int index) {
  if (!fwReady || index<0 || index>=(int)e.song.subsong.size()) return 0;
  return e.removeSubSong(index)?1:0;
}

EMSCRIPTEN_KEEPALIVE int fw_subsong_set_name(int index, const char* name) {
  if (!fwReady || name==NULL || index<0 || index>=(int)e.song.subsong.size()) return 0;
  std::string v=name;
  e.lockEngine([index,v]() { e.song.subsong[index]->name=v; });
  return 1;
}

// ---- instrument list ----

// removes an instrument. patterns that used later instruments are renumbered by the engine.
EMSCRIPTEN_KEEPALIVE int fw_ins_del(int index) {
  if (!fwReady || index<0 || index>=(int)e.song.ins.size()) return 0;
  e.stop();
  e.delInstrument(index);
  return 1;
}

// adds a copy of an instrument at the end. returns its index, -1 when the song is full.
EMSCRIPTEN_KEEPALIVE int fw_ins_dup(int index) {
  DivInstrument* ins=fwIns(index);
  if (ins==NULL) return -1;
  DivInstrument* copy=new DivInstrument(*ins);
  int len=e.addInstrumentPtr(copy);
  return len<0?-1:len-1;
}

// moves an instrument one place up (dir<0) or down. patterns follow. returns its new index, -1 if it stays.
EMSCRIPTEN_KEEPALIVE int fw_ins_move(int index, int dir) {
  if (!fwReady || index<0 || index>=(int)e.song.ins.size()) return -1;
  e.stop();
  if (dir<0) return e.moveInsUp(index)?index-1:-1;
  return e.moveInsDown(index)?index+1:-1;
}

// effect columns of a channel, 1 to 8
EMSCRIPTEN_KEEPALIVE int fw_chan_set_effect_cols(int chan, int cols) {
  if (!fwReady || e.curSubSong==NULL) return 0;
  if (chan<0 || chan>=e.getTotalChannelCount() || cols<1 || cols>DIV_MAX_EFFECTS) return 0;
  DivSubSong* s=e.curSubSong;
  e.lockEngine([s,chan,cols]() { s->pat[chan].effectCols=cols; });
  return 1;
}

// keeps playing the current order over and over instead of moving on
EMSCRIPTEN_KEEPALIVE void fw_set_repeat_pattern(int on) {
  if (!fwReady) return;
  e.setRepeatPattern(on!=0);
}

EMSCRIPTEN_KEEPALIVE int fw_play_row(int row) {
  if (!fwReady) return 0;
  return e.playToRow(row)?1:0;
}

// ---- chip settings ----

EMSCRIPTEN_KEEPALIVE int fw_chip_set_mix(int index, float vol, float pan, float panFR) {
  if (!fwReady || index<0 || index>=e.song.systemLen) return 0;
  e.lockEngine([index,vol,pan,panFR]() {
    e.song.systemVol[index]=vol;
    e.song.systemPan[index]=pan;
    e.song.systemPanFR[index]=panFR;
  });
  return 1;
}

// flags: key=value lines, the same text Furnace stores in the song
EMSCRIPTEN_KEEPALIVE int fw_chip_set_flags(int index, const char* flags) {
  if (!fwReady || index<0 || index>=e.song.systemLen || flags==NULL) return 0;
  e.lockEngine([index,flags]() {
    e.song.systemFlags[index].clear();
    e.song.systemFlags[index].loadFromMemory(flags);
  });
  e.updateSysFlags(index,true,true);
  return 1;
}

EMSCRIPTEN_KEEPALIVE int fw_ins_set_type(int index, int type) {
  DivInstrument* ins=fwIns(index);
  if (ins==NULL || type<0 || type>=DIV_INS_MAX) return 0;
  e.lockEngine([ins,type]() { ins->type=(DivInstrumentType)type; });
  e.notifyInsChange(index);
  return 1;
}

// ---- exports ----

// kind: 0 .fur, 1 .dmf, 2 .vgm, 3 text, 4 command stream. returns size (0 = failed, see fw_last_error).
// ---- export of a block of rows ----
// fw_crop_begin turns the subsong into one order holding rows from..to of `order`, fw_crop_end puts
// everything back. the rows are copied into pattern numbers no order uses, so the song's own
// patterns are never written to.
static struct {
  bool on=false;
  int ordersLen=0, patLen=0, chans=0;
  unsigned char ord0[DIV_MAX_CHANS];
  unsigned char tmp[DIV_MAX_CHANS];
  short* old[DIV_MAX_CHANS];
} fwCrop;

EMSCRIPTEN_KEEPALIVE void fw_crop_end() {
  if (!fwReady || !fwCrop.on || e.curSubSong==NULL) return;
  DivSubSong* s=e.curSubSong;
  e.stop();
  e.lockEngine([s]() {
    for (int c=0; c<fwCrop.chans; c++) {
      DivPattern* p=s->pat[c].getPattern(fwCrop.tmp[c],true);
      if (fwCrop.old[c]!=NULL) {
        memcpy(p->data,fwCrop.old[c],sizeof(p->data));
        free(fwCrop.old[c]);
        fwCrop.old[c]=NULL;
      } else {
        p->clear();
      }
      s->orders.ord[c][0]=fwCrop.ord0[c];
    }
    s->ordersLen=fwCrop.ordersLen;
    s->patLen=fwCrop.patLen;
  });
  fwCrop.on=false;
  e.setOrder(0);
}

EMSCRIPTEN_KEEPALIVE int fw_crop_begin(int order, int from, int to) {
  if (!fwReady || e.curSubSong==NULL) return 0;
  if (fwCrop.on) fw_crop_end();
  DivSubSong* s=e.curSubSong;
  if (order<0 || order>=s->ordersLen || from<0 || to>=s->patLen || from>to) return 0;
  e.stop();
  int chans=e.getTotalChannelCount();
  fwCrop.chans=chans;
  fwCrop.ordersLen=s->ordersLen;
  fwCrop.patLen=s->patLen;
  e.lockEngine([s,order,from,to,chans]() {
    for (int c=0; c<chans; c++) {
      bool used[DIV_MAX_PATTERNS];
      memset(used,0,sizeof(used));
      for (int o=0; o<s->ordersLen; o++) used[s->orders.ord[c][o]]=true;
      int tmp=0;
      for (int j=DIV_MAX_PATTERNS-1; j>=0; j--) if (!used[j]) { tmp=j; break; }
      fwCrop.tmp[c]=(unsigned char)tmp;
      fwCrop.ord0[c]=s->orders.ord[c][0];
      fwCrop.old[c]=NULL;
      if (s->pat[c].data[tmp]!=NULL) {
        fwCrop.old[c]=(short*)malloc(sizeof(s->pat[c].data[tmp]->data));
        memcpy(fwCrop.old[c],s->pat[c].data[tmp]->data,sizeof(s->pat[c].data[tmp]->data));
      }
      DivPattern* src=s->pat[c].getPattern(s->orders.ord[c][order],false);
      // the instrument and volume a channel had on entering the block: last ones set before it
      short ins=-1, vol=-1;
      for (int o=order; o>=0 && (ins<0 || vol<0); o--) {
        DivPattern* back=s->pat[c].getPattern(s->orders.ord[c][o],false);
        for (int r=(o==order)?from-1:s->patLen-1; r>=0 && (ins<0 || vol<0); r--) {
          if (ins<0 && back->data[r][2]>=0) ins=back->data[r][2];
          if (vol<0 && back->data[r][3]>=0) vol=back->data[r][3];
        }
      }
      short rows[DIV_MAX_ROWS][DIV_MAX_COLS];
      memcpy(rows,src->data,sizeof(rows));
      DivPattern* dst=s->pat[c].getPattern(tmp,true);
      dst->clear();
      for (int r=from; r<=to; r++) memcpy(dst->data[r-from],rows[r],sizeof(rows[r]));
      if (dst->data[0][2]<0) dst->data[0][2]=ins;
      if (dst->data[0][3]<0) dst->data[0][3]=vol;
    }
    for (int c=0; c<chans; c++) s->orders.ord[c][0]=fwCrop.tmp[c];
    s->ordersLen=1;
    s->patLen=to-from+1;
  });
  fwCrop.on=true;
  e.setOrder(0);
  return 1;
}

EMSCRIPTEN_KEEPALIVE int fw_export(int kind, int loop) {
  if (!fwReady) return 0;
  if (fwSaved!=NULL) {
    fwSaved->finish();
    delete fwSaved;
    fwSaved=NULL;
  }
  e.stop();
  switch (kind) {
    case 0: fwSaved=e.saveFur(); break;
    case 1: fwSaved=e.saveDMF(26); break;
    case 2: fwSaved=e.saveVGM(NULL,loop!=0); break;
    case 3: fwSaved=e.saveText(false); break;
    case 4: fwSaved=e.saveCommand(); break;
    default: return 0;
  }
  if (fwSaved==NULL) return 0;
  return (int)fwSaved->size();
}

// offline audio render: call begin, then fw_render() while fw_is_playing(), then end.
EMSCRIPTEN_KEEPALIVE int fw_render_begin(int loops) {
  if (!fwReady) return 0;
  e.stop();
  e.setOrder(0);
  if (!e.play()) return 0;
  e.setLoops(loops<0?1:(loops+1));
  return 1;
}

EMSCRIPTEN_KEEPALIVE void fw_render_end() {
  if (!fwReady) return;
  e.stop();
  e.setLoops(-1);
}

}
