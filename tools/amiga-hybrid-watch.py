#!/usr/bin/env python3.11
"""Boot a hybrid song disk in the emulator and read the player's own variables once a second: late blocks, PROCESSOR
percent, TOO SLOW, and with "mouse" the cutoff and the sound above 1 kHz at three mouse positions. With "keys" it presses
F1 to F10 and Shift and compares the mask of the core, the text and colours on the screen and the loudness with what they must do.
With "sum" it compares every output checksum the screen holds with the app's wasm (public/amiga-hybrid) playing the same song.

  python3.11 tools/amiga-hybrid-watch.py DISK.adf SECONDS [mouse] [slow] [jit] [keys] [sum]     one run; PURPOSE=text names the emulator
  python3.11 tools/amiga-hybrid-watch.py --all "FOLDER OF THE DISKS"                all runs of RUNS that have no result yet

slow: the emulated processor slows down for 12 s and speeds up again; TOO SLOW must show and go. The disk must hold the
present core and player. 68060, silent, one emulator at a time, stopped by its pid. Starts nothing while
~/.claude/hooks/machine_room.py says full (exit code 3). Results: test-data/amiga-hybrid-watch/.
"""
import importlib.util, json, os, re, shutil, struct, subprocess, sys, tempfile, time, wave
import numpy as np
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT=R+"/test-data/amiga-hybrid-watch"
RUNS=(("Player round 3.adf","30","mouse","slow"),("Player round 3.adf","30","jit","mouse"),("Awake round 3.adf","200"))
NAMES="hl_vars load_sum load_shown slow_for slow_shown mouse_to mouse_now mouse_works key_mask t_bank label_at bar_wide bar_count key_tracks sum_held sum_lost sum_blocks".split()
def mod(n,p):
    sp=importlib.util.spec_from_file_location(n,R+p); m=importlib.util.module_from_spec(sp); sp.loader.exec_module(m); return m
abc=mod("abc_","/tools/adf-boot-check.py"); hd=mod("hd","/tools/amiga-hybrid-disk.py")


def room():
    if subprocess.run(["python3",os.path.expanduser("~/.claude/hooks/machine_room.py")]).returncode:
        print("machine full, not started"); sys.exit(3)


def result(adf,opt): return OUT+"/"+"-".join([os.path.splitext(os.path.basename(adf))[0].replace(" ","_"),*opt])


def symbols(adf):
    """Where the player keeps its variables, from its listing; the disk must be this very player."""
    w=tempfile.mkdtemp(prefix="hywatch-")
    try:
        disk,parts=hd.read_disk(w,adf); mine,_=hd.build(w,parts[1],[],0xFFFF,0); at=struct.unpack_from(">I",mine,hd.SONG_DISK)[0]
        same=lambda d: d[:hd.SONG_NAME[0]]+d[sum(hd.SONG_NAME):at]
        if same(disk)!=same(mine): sys.exit("%s: not the present player"%adf)
        l=open(w+"/img.lst").read()
        hd.CORE_OFFSETS=dict(MUTE="hs_mute"); core=hd.core_offsets(w)
        global SONG; SONG=parts[1]
        return dict({n:int(re.search(r"^([0-9A-F]{8}) %s$"%n,l,re.M)[1],16) for n in NAMES},hs_mute=core["MUTE"])
    finally: shutil.rmtree(w)


if __name__=="__main__" and sys.argv[1]=="--all":
    for name,*args in RUNS:
        adf=os.path.join(sys.argv[2],name)
        if os.path.exists(result(adf,args[1:])+".json"): continue
        code=subprocess.run([sys.executable,__file__,adf,*args]).returncode
        if code==3: sys.exit(3)
    sys.exit(0)
if __name__!="__main__": raise SystemExit
adf,secs,opt=os.path.abspath(sys.argv[1]),int(sys.argv[2]),sys.argv[3:]
sym=symbols(adf); room(); os.makedirs(OUT,exist_ok=True)
w=tempfile.mkdtemp(prefix="hywatch-"); cfg,wav=w+"/run.uae",w+"/rec.wav"
extra=hd.MACHINES["68060"]+(";cachesize=8192" if "jit" in opt else "")
open(cfg,"w").write("config_description=%s\nfloppy0=%s\n"%(os.environ.get("PURPOSE") or "devilbox: hybrid watch "+" ".join(opt),adf)+abc.COMMON+abc.CFG["a1200"]+extra.replace(";","\n")+"\n")
p=subprocess.Popen([abc.FORK,"-f",cfg,"-G","--log"],stdout=open(w+"/log","w"),stderr=subprocess.STDOUT,env=dict(os.environ,SDL_AUDIO_DRIVER="dummy",SDL_AUDIODRIVER="dummy"))
print("pid",p.pid,opt,flush=True); rows=[]; bad=[]
done=False
try:
    k=abc.own_socket(p.pid); ipc=lambda c,t=10: abc.ipc(k,c,t); rd=lambda a,n=4: abc.rd(k,a,n)
    ipc("READ_MEM\t1024\t4",60); print(subprocess.run("lsof -p %d | grep -i '[.]adf$'"%p.pid,shell=True,capture_output=True,text=True).stdout.strip())
    t=time.time()
    while rd(0x400)!=0x504C4159:
        if time.time()-t>120: sys.exit("no PLAY, crumb %08x"%rd(0x400))
        time.sleep(.3)
    st=rd(sym["hl_vars"]+8); print("PLAY after %.1f s"%(time.time()-t),"config cachesize:",ipc("GET_CONFIG\tcachesize"))
    # With the ALARM bit of CIA B a read of the line counter is not held still, so a carry between two bytes gives PROCESSOR 999.
    alarm=rd(0xBFDF00,1)&0x80; print("[ERROR] the line counter can tear" if alarm else "[OK] the line counter is held while it is read",flush=True)
    ipc("AUDIO_RECORD\t"+wav); t0=time.time(); at0=rd(st)+rd(st+4)
    # The recording runs in the emulator's time, not the clock's: a block is 572 samples, a late one plays the last again.
    heard=lambda: (rd(st)+rd(st+4)-at0)*572*124/3546895
    def row(tag=""):
        r=dict(t=round(time.time()-t0,1),mixed=rd(st),late=rd(st+4),pct=rd(sym["load_shown"],2),slowfor=rd(sym["slow_for"],2),slow=rd(sym["slow_shown"],1),sumAt=rd(sym["sum_held"]),sum=rd(sym["sum_held"]+4),sumLost=rd(sym["sum_lost"],1),mouse=rd(sym["mouse_to"],2),now=rd(sym["mouse_now"],2)>>8,tag=tag); rows.append(r); return r
    def report(name,rs):
        a,b=rs[0],rs[-1]; l=[(x["t"],y["late"]-x["late"]) for x,y in zip(rs,rs[1:]) if y["late"]>x["late"]]
        print(name,"blocks",b["mixed"]-a["mixed"],"late",b["late"]-a["late"],"late at boot",a["late"],"pct median %d max %d"%(np.median([r["pct"] for r in rs]),max(r["pct"] for r in rs)),"seconds with TOO SLOW",sum(r["slow"]>0 for r in rs),"where",l[:20],"speed %.2f"%((b["mixed"]-a["mixed"])*572*124/3546895/(b["t"]-a["t"])),flush=True)
    while time.time()-t0<secs: row(); time.sleep(.9)
    report("PLAIN",rows)
    if "sum" in opt:
        # a row read between the two longwords would pair a block with the sum before it: only pairs seen twice count
        seen=[(r["sumAt"],r["sum"]) for r in rows]; held=sorted({p for p in seen if p[0] and seen.count(p)>1})
        open(w+"/song.hyb","wb").write(SONG)
        js="""const fs=require('fs'),m=await require(process.argv[4])({wasmBinary:fs.readFileSync(process.argv[1]+'/AmigaHybrid.wasm')});
const song=fs.readFileSync(process.argv[2]),p=m._malloc(song.length),o=m._malloc(4096);m.HEAPU8.set(song,p);
if(m._hy_wasm_load(p,song.length,48000))throw new Error('load');const out=[];
let own=0x811c9dc5; // the sum made here from the blocks the wasm gives, and the wasm's own sum beside it: both must be the disk's
for(let b=1;b<=+process.argv[3];b++){const v=new DataView(m.HEAPU8.buffer,o,4*m._hy_wasm_mix_block(o));
 for(let i=0;i<v.byteLength;i+=4)own=Math.imul(own^v.getUint32(i),16777619);
 if(!(b&255)){if(m._hy_wasm_sum(0)!==b||m._hy_wasm_sum(1)>>>0!==own>>>0)throw new Error('the wasm holds another sum than its blocks give at block '+b);out.push([b,own>>>0])}}
console.log(JSON.stringify(out))"""
        shutil.copy(R+"/public/amiga-hybrid/AmigaHybrid.js",w+"/AmigaHybrid.cjs")  # the package is "module": node takes it as CommonJS only by this name
        host=subprocess.run(["node","-e","(async()=>{%s})()"%js,R+"/public/amiga-hybrid",w+"/song.hyb",str(max([b for b,_ in held],default=256)),w+"/AmigaHybrid.cjs"],capture_output=True,text=True)
        want=dict(json.loads(host.stdout)) if host.returncode==0 else print("[ERROR] the wasm gave no sums:",host.stderr[-300:]) or {}
        good=len(held)>=3 and all(want.get(b)==v for b,v in held) and not rows[-1]["sumLost"]; bad.append(not good)
        print("[OK]" if good else "[ERROR]","output checksum: %d held sums, lost %d, summed %d of %d mixed"%(len(held),rows[-1]["sumLost"],rd(sym["sum_blocks"]),rd(st)))
        for b,v in held: print("  block %6d  disk %08X  wasm %08X"%(b,v,want.get(b,0)),"" if want.get(b)==v else "DIFFERENT")
    if "mouse" in opt:
        marks,n0=[],len(rows)
        print("mouse_works",rd(sym["mouse_works"],1),"start",rd(sym["mouse_to"],2))
        for turn in range(10):
            for want in (0,128,255):
                ans=None
                for _ in range(200):
                    d=want-rd(sym["mouse_to"],2)
                    if abs(d)<=3: break
                    ans=ipc("SEND_MOUSE\t%d\t0\t0"%max(-24,min(24,d))); time.sleep(.06)
                time.sleep(.7); a=heard(); time.sleep(1.5); marks.append((want,a,heard())); row(str(want))
                if turn==0:
                    print("want",want,"mouse_to",rows[-1]["mouse"],"mouse_now",rows[-1]["now"],"reply",ans)
        report("MOUSE",rows[n0:])
    if "keys" in opt:
        n0,tracks,bars=len(rows),rd(sym["key_tracks"],2),rd(sym["bar_count"],2); every=(1<<tracks)-1; SHIFT=0x60; quiet=[]; pictures={}
        def press(key,shift=False):
            for code,down in ([(SHIFT,1)] if shift else [])+[(key,1),(key,0)]+([(SHIFT,0)] if shift else []):
                ipc("SEND_KEY\t%d\t%d"%(code,down)); time.sleep(.15)
            time.sleep(.6)
        def check(what,mask,bank):
            """The player's mask, the core's mask, the bank line and the colour of the number under every meter (6 = silent)."""
            chip=abc.dump_mem(k,hd.SCREEN,3*10240,w); at=27*8*40+rd(sym["label_at"],2); wide=rd(sym["bar_wide"],2)
            red=sum(1<<t for t in range(bars) if sum(any(chip[at+t*wide+q*10240+40*y] for y in range(8))<<q for q in range(3))==6)
            text=b"".join(rd(sym["t_bank"]+i,1).to_bytes(1,"big") for i in range(20)).split(b"\0")[0].decode().strip()
            line="BANK %d TRACKS %d-%d"%(bank,bank*8-7,min(bank*8,tracks)); picture=chip[3*320:4*320]
            got=(rd(sym["key_mask"])&every,rd(rd(sym["hl_vars"]+4)+sym["hs_mute"])&every,red,text)
            good=got==(mask,mask,mask&(1<<bars)-1,line) and pictures.setdefault(bank,picture)==picture and len(set(pictures.values()))==len(pictures)
            print("[OK]" if good else "[ERROR]",what,"mask %x core %x red %x %s"%got,"" if good else "wanted %x %s"%(mask,line),flush=True); bad.append(not good); row("keys")
        F=lambda n: 0x4F+n
        check("at the start",0,1); press(F(1)); check("F1 mutes track 1",1,1); press(F(1)); check("F1 again gives it back",0,1)
        press(F(2),True); check("Shift F2: track 2 alone",every&~2,1); press(F(2),True); check("Shift F2 again: all tracks",0,1)
        if tracks>8:
            press(F(10)); check("F10: next bank",0,2); press(F(1)); check("F1 in bank 2 mutes track 9",1<<8,2); press(F(1)); check("F1 again",0,2)
            press(F(9)); check("F9: bank before",0,1)
        for on in (True,False):
            for bank in range((tracks+7)//8):
                for n in range(1,min(8,tracks-8*bank)+1): press(F(n))
                if bank<(tracks-1)//8: press(F(10))
            check("every track "+("muted" if on else "back"),every if on else 0,(tracks+7)//8); time.sleep(4); a=heard(); time.sleep(4); quiet.append((a,heard()))
            for _ in range(tracks//8): press(F(9))
        report("KEYS",rows[n0:])
    if "slow" in opt:
        n0=len(rows); print("cpu speed",ipc("GET_CPU_SPEED"),"->",ipc("SET_CPU_SPEED\t0"),"cfg",ipc("SET_CONFIG\tcpu_speed\treal"))
        for _ in range(12): row("slow"); time.sleep(.9)
        report("SLOWED",rows[n0:]); n0=len(rows); print(ipc("SET_CPU_SPEED\t-1"),ipc("SET_CONFIG\tcpu_speed\tmax"))
        for _ in range(15): row("max"); time.sleep(.9)
        report("MAX AGAIN",rows[n0:]); print("slow flag:",[r["slow"] for r in rows if r["tag"] in("slow","max")],[r["pct"] for r in rows if r["tag"] in("slow","max")])
    if os.environ.get("PLANES"): open(os.environ["PLANES"],"wb").write(abc.dump_mem(k,hd.SCREEN,3*10240,w))  # the three bitplanes, to look at
    end=heard(); print(ipc("AUDIO_RECORD\toff")); time.sleep(.5)
    print("emulator log:",[l.strip()[-140:] for l in open(w+"/log",errors="replace") if "JIT" in l][:4])
    f=wave.open(wav); sr=f.getframerate(); x=np.frombuffer(f.readframes(f.getnframes()),"<i2").reshape(-1,f.getnchannels()).mean(1)
    if "keys" in opt:
        off,on=(float(np.std(x[int(a*sr):int(b*sr)])) for a,b in quiet); bad.append(not off<on/50)
        print("[ERROR]" if bad[-1] else "[OK]","loudness with every track muted %.1f, back %.1f"%(off,on))
    if "mouse" in opt:
        print("recording %.1f s, blocks heard %.1f s"%(len(x)/sr,end))
        for want in (0,128,255):
            hi=lo=0
            for m,a,b in marks:
                if m!=want: continue
                y=x[int(a*sr):int(b*sr)]; q=np.abs(np.fft.rfft(y*np.hanning(len(y))))**2; fr=np.fft.rfftfreq(len(y),1/sr); hi+=q[fr>1000].sum(); lo+=q.sum()
            print("mouse",want,"above 1 kHz %.1f dB of the whole, absolute %.1f dB"%(10*np.log10(hi/lo),10*np.log10(hi)))
    done=True
finally:
    p.terminate()
    try: p.wait(5)
    except subprocess.TimeoutExpired: p.kill(); p.wait()
    if done: json.dump(rows,open(result(adf,opt)+".json","w"))
    shutil.rmtree(w); print("stopped pid",p.pid,flush=True)
sys.exit(1 if alarm or any(bad) else 0)
