#!/usr/bin/env python3
"""Boot-check Amiga player ADFs (third-party/amiga-adf, public/amiga-adf) in the Amiberry fork.

  python3 tools/adf-boot-check.py public/amiga-adf/Anders_0land.adf --purpose "DEViLBOX ADF agent N: boot check"
  python3 tools/adf-boot-check.py A.adf B.adf [--only NAME] [--failed] [--ref uade.wav] [--target a500|a1200]

Per ADF: starts ONLY the fork /Users/spot/Code/Emulators/amiberry/build/Amiberry.app (headless, small
window, never /Applications, never fs-uae), finds its IPC socket by that pid, proves the disk is inserted
with `lsof -p <pid> | grep -i adf`, then reads over IPC:
  - the stage crumb at chip $400 (4 ASCII bytes; "PLAY" when the player runs; "ADRE"/"BUSE"/"ILLG"/... = crash, see CRASH_CRUMBS),
  - DMACONR ($DFF002) 6 x 0.7 s starting 8 s after PLAY (audio DMA bits 0-3),
and records the Paula mix with AUDIO_RECORD, giving per-second peak and RMS.
--ref <wav> (e.g. `npx tsx tools/uade-audit/render-devilbox.ts <song> ref.wav`): onset-aligned whole-file
RMS/peak delta in dB, both folded to mono as (L+R)/2.
--paula-ref <log> (npx tsx tools/uade-audit/paula-log.ts <song> ref.log 24): every Paula register write of the disk
against UADE's: same values, same order, same time to 12 ms, per channel. Prefer it to --ref, whose envelope
correlation fails on correct disks: after a DMA stop the real Paula holds the last sample value (a DC level) where
UADE goes to 0, and a flat or near-silent second has no envelope to correlate.
--sweep N: the next N disks of the manifest that have no register comparison for their current image yet. Makes
the UADE log itself from the song the disk was built with (public/data/songs) and stores each verdict as it comes.
Verdict ERROR = the emulator itself failed (no answer, empty recording); --sweep tries once more and does not count it as done.
Verdict PASS = PLAY seen, no crash crumb, DMA bit on in >=1 poll, WAV peak > 200 in each of the last 3 s.
Results are stored per ADF name in test-data/adf-boot-check.json (resumable: finished PASS rows are
skipped unless named with --only; --failed re-runs only non-PASS rows). The kill only targets the pid
this script started. Target (a500 = 68000/KS1.3, a1200 = AGA/68020/KS3.1) comes from
public/amiga-adf/manifest.json by ADF file name, or --target.
"""
import argparse, json, os, re, shutil, subprocess, sys, tempfile, time, wave, socket
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FORK = "/Users/spot/Code/Emulators/amiberry/build/Amiberry.app/Contents/MacOS/Amiberry"
KICK = "/Users/spot/Code/UpRough/Up_Rough_Demo_System/web/maker/public/puae"
RESULTS = os.path.join(ROOT, "test-data", "adf-boot-check.json")
MANIFEST = os.path.join(ROOT, "public", "amiga-adf", "manifest.json")

COMMON = """use_gui=no
cpu_speed=real
bogomem_size=2
fastmem_size=0
nr_floppies=1
floppy0type=0
floppy_speed=800
sound_output=exact
sound_volume=0
gfx_fullscreen_amiga=false
"""
CFG = {
    "a500": "kickstart_rom_file=%s/kick34005.A500\nchipset=ocs\ncpu_type=68000\ncpu_model=68000\n"
            "cpu_compatible=true\ncycle_exact=true\nchipmem_size=1\ngfx_width=360\ngfx_height=284\n" % KICK,
    "a1200": "kickstart_rom_file=%s/kick40068.A1200\nchipset=aga\ncpu_type=68020\ncpu_model=68020\n"
             "cpu_compatible=true\ncycle_exact=true\nchipmem_size=4\nsound_filter=off\nsound_interpol=none\n"
             "blitter_cycle_exact=true\ncpu_cycle_exact=true\ngfx_width=360\ngfx_height=284\n" % KICK,
}


def ipc(sock, cmd, timeout=6):
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        s.settimeout(timeout); s.connect(sock); s.sendall((cmd + "\n").encode())
        return s.recv(65536).decode(errors="replace").strip()
    finally:
        s.close()


def own_socket(pid, timeout=40):
    # A second Amiberry auto-numbers its socket, so match by owning pid, never by the base path.
    end = time.time() + timeout
    while time.time() < end:
        for p in subprocess.run("ls /tmp/amiberry*.sock 2>/dev/null", shell=True, capture_output=True, text=True).stdout.split():
            if str(pid) in subprocess.run(["lsof", "-t", p], capture_output=True, text=True).stdout.split():
                return p
        time.sleep(1)
    return None


def rd(sock, addr, width):
    return int(ipc(sock, "READ_MEM\t%d\t%d" % (addr, width)).split()[-1])


def cram_from_state(path):
    # Chip RAM out of an Amiberry savestate (savestate.cpp save_chunk): "CRAM", u32 chunklen counted from the
    # name, u32 flags (bit0 zlib), [u32 rawlen if zlib], data.
    import struct, zlib
    b = open(path, "rb").read()
    i = b.find(b"CRAM")
    if i < 0:
        raise RuntimeError("no CRAM chunk in %s" % path)
    ln, fl = struct.unpack(">II", b[i + 4:i + 12])
    if fl & 1:
        return zlib.decompress(b[i + 16:i + ln])
    return b[i + 12:i + ln]


def dump_mem(sock, addr, ln, tmpdir):
    # One SAVESTATE call instead of ln/4 READ_MEM calls (IPC is served once per frame: 512 KB took >7 min).
    st = os.path.join(tmpdir, "dump.uss")
    ipc(sock, "SAVESTATE\t%s\t%s" % (st, os.path.join(tmpdir, "dump.uae")), timeout=30)
    try:
        chip = cram_from_state(st)
    finally:
        for f in (st, os.path.join(tmpdir, "dump.uae")):
            if os.path.exists(f):
                os.remove(f)
    if addr + ln <= len(chip):
        return chip[addr:addr + ln]
    # shortcut: non-chip ranges (slow/fast RAM) still read 4 bytes per call; parse BRAM/FRAM chunks if those get dumped often.
    return b"".join(rd(sock, addr + o, 4).to_bytes(4, "big") for o in range(0, ln, 4))[:ln]


def load_mono(path):
    w = wave.open(path)
    a = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float64)
    a = a.reshape(-1, w.getnchannels())
    return a.mean(1) if a.shape[1] > 1 else a[:, 0], w.getframerate(), a  # (L+R)/2 mono fold


def wav_stats(path):
    mono, sr, raw = load_mono(path)
    per = []
    for i in range(0, len(mono), sr):
        seg = raw[i:i + sr]
        per.append({"peak": int(np.abs(seg).max()), "rms": round(float(np.sqrt((seg ** 2).mean())), 1)})
    return mono, sr, per


def onset(m, thr=300):
    i = np.argmax(np.abs(m) > thr)
    return int(i) if np.abs(m).max() > thr else 0


def ref_delta(mono, sr, refpath):
    ref, rsr, _ = load_mono(refpath)
    a, b = mono[onset(mono):], ref[onset(ref):]
    if sr == rsr:  # threshold onsets differ by ~1 ms between emulators; the 10 ms envelope bins need sample alignment, so refine by waveform lag (gate unchanged)
        x = a[sr:3 * sr]
        if len(x) == 2 * sr and x.std() > 0 and len(b) > 3 * sr + 300:
            lag = max(range(-300, 301), key=lambda l: float(np.dot(x, b[sr + l:3 * sr + l])))
            b = b[max(lag, 0):] if lag >= 0 else np.concatenate([np.zeros(-lag), b])
    n = int(min(len(a) / sr, len(b) / rsr) * min(sr, rsr))
    if n <= 0:
        return None
    a = a[:int(n / min(sr, rsr) * sr)]; b = b[:int(n / min(sr, rsr) * rsr)]
    db = lambda x, y: round(20 * np.log10(max(x, 1e-9) / max(y, 1e-9)), 2)
    rms = lambda x: float(np.sqrt((x ** 2).mean()))
    return {"seconds": round(n / min(sr, rsr), 1), "rms_delta_db": db(rms(a), rms(b)),
            "peak_delta_db": db(np.abs(a).max(), np.abs(b).max()), **env_corr(a, sr, b, rsr)}


def env_corr(a, sr, b, rsr):
    """Per-second Pearson corr of 10 ms RMS envelopes (onset aligned). None = silent in the reference: not judged."""
    def env(x, f):
        h = f // 100; k = len(x) // h
        return np.sqrt((x[:k * h].reshape(k, h) ** 2).mean(1))
    ea, eb = env(a, sr), env(b, rsr)
    n = min(len(ea), len(eb))
    cs = []
    for s in range(0, n // 100):
        x, y = ea[s * 100:(s + 1) * 100], eb[s * 100:(s + 1) * 100]
        cs.append(round(float(np.corrcoef(x, y)[0, 1]), 3) if y.std() > 0 and x.std() > 0 else (0.0 if y.std() > 0 else None))
    return {"corr_per_s": cs, "corr_overall": round(float(np.corrcoef(ea[:n], eb[:n])[0, 1]), 3)}


# every exception crumb uade_probe.s writes; all of them spin, so waiting 90 s only hides the PC
CRASH_CRUMBS = (b"ADRE", b"BUSE", b"PRIV", b"CHK ", b"TRPV", b"TRCE", b"UNIN", b"SPUR", b"ILVL", b"ILLG", b"DIV0", b"LINA")


# Oktalyzer writes the length of a mixed channel as a table value for the note, plus one word when INTREQR shows
# that Paula has already fetched the previous buffer (player hunk 0 +$ED8 and +$F06, sum at +$C54). That keeps the buffers
# in step with the 50 Hz timer, so which ticks get the extra word depends on where in the tick playback started.
# Measured over 1746 disk and 2392 UADE lengths: always the table value or one more, and the running sums never
# part by more than 2 words. So single lengths may differ by a word, the running sum by 3.
CLOCKED_LENGTHS = {"Oktalyzer.adf"}
# Ticked by the vertical blank, not a CIA timer. A PAL frame has 313 lines on the Amiga (49.92 Hz) and 312 in UADE's model
# (custom.c, lof = 0; 50.08 Hz), so UADE's times are stretched by this much before they are compared.
VBLANK_TICKED = {"PreTracker.adf", "VoodooSupremeSynthesizer.adf"}
UADE_FRAME = 313 / 312

# UADE plays the Protracker 4 songs with PTK-Prowiz, which writes the loop address and length again on every row, and 0 on a
# channel without a note yet. libpt4 writes them once. A register that gets the value it holds does not change, so for
# these disks addresses and lengths are compared by value changes. A restarted note whose sample equals its loop is then
# only seen in its period and volume.
LOOP_REPEATS = {"Protracker4.adf"}
# UADE misses some audio interrupts right after a sample start (SoundImages: 7 of 62 in 12 s), and this player writes the loop in
# that interrupt. The driver turns the DMA on and clears INTREQ three instructions later. UADE raises the interrupt at the next
# line start; when that falls between the two writes, the driver clears it. The disk's emulator never hit that gap.
# unheard_loops() lets such a write pass only while nobody can hear it.
LOST_LOOPS = {"SoundImages.adf"}
# Its own song (pt4x_40.mod, 40 samples) is one UADE cannot play: it leaves out the notes of samples 32 to 40. The sweep
# puts an ordinary MOD on a scratch copy of the disk instead.
UADE_SONG = {"Protracker4.adf": "public/data/songs/amigaklang/Virgill-mothership.mod"}


def clocked_miss(want, got):
    """Indices where a clocked length is more than a word off, or the lengths written so far drift apart."""
    miss, drift = [], 0
    for i, (w, g) in enumerate(zip(want, got)):
        drift += g - w
        if abs(g - w) > 1 or abs(drift) > 3:
            miss.append(i)
    return miss


def emulated_seconds(log):
    """Emulated time of the newest line in the fork's register log; wall time runs ahead of it on a busy Mac."""
    with open(log, "rb") as f:
        f.seek(max(0, os.path.getsize(log) - 400))
        t = re.findall(rb"^(\d+) ", f.read(), re.M)
    return int(t[-1]) / 3546895.0 if t else 0.0


def paula_writes(path, disk):
    """{(channel, register): [(seconds, value)]}. Disk times are colour clocks and its pointer halves are hex."""
    out, high = {}, {}
    for line in open(path, errors="replace"):
        m = re.match(r"([\d.]+) AUD([0-3])(LCH|LCL|LEN|PER|VOL) (\w+)$", line.strip())
        if not m:
            continue
        t, c, reg = float(m[1]) / (3546895.0 if disk else 1.0), int(m[2]), m[3]
        v = int(m[4], 16 if disk and reg in ("LCH", "LCL") else 10)
        if reg == "LCH":
            high[c] = v; continue
        if reg == "LCL":
            reg, v = "PTR", high.get(c, 0) << 16 | v
        elif reg == "VOL":  # 7 bits count; UADE logs 64 as 63; a 68000 byte write puts the byte in both halves
            v = min(v & 0x7F, 63)
            # CLR.W on a 68000 reads the register first, and that bus cycle writes the prefetched word to it. The
            # emulator shows it 4-5 clocks (1.4 us) before the 0, UADE does not (BenDaglish: CLR.W 8(A2), $2348 -> $2348).
            prev = out.get((c, reg))
            if disk and v == 0 and prev and t - prev[-1][0] < 6 / 3546895.0:
                prev.pop()
        out.setdefault((c, reg), []).append((t, v))
    return out


HELD = ("VOL", "PER")


def held(writes):
    """Only the writes that change the value: writing the volume or period a channel already has does nothing."""
    return [w for i, w in enumerate(writes) if not i or w[1] != writes[i - 1][1]]


def unheard_loops(ref, disk, offset):
    """The disk's writes without the loop writes (address and length) UADE leaves out although nobody can hear them: UADE
    started a sample one tick before, and starts the next one on that channel before the sample reaches its loop."""
    out = dict(disk)
    for ch in range(4):
        starts, lens = ref.get((ch, "PTR"), []), ref.get((ch, "LEN"), [])
        drop = set()
        for t, _ in disk.get((ch, "PTR"), []):
            t -= offset
            before = [i for i, (u, _) in enumerate(starts) if u < t - 0.012]
            if not before or any(abs(u - t) <= 0.012 for u, _ in starts):
                continue
            i = before[-1]
            u, following = starts[i][0], starts[i + 1][0] if i + 1 < len(starts) else None
            words = [n for v, n in lens if abs(v - u) <= 0.001]
            pers = [(v, p) for v, p in ref.get((ch, "PER"), []) if following and v < following and p]
            pers = [p for v, p in pers if v > u] + [p for v, p in pers if v <= u][-1:]
            if t - u < 0.032 and words and pers and following - u < words[0] * 2 * min(pers) / 3546895.0:
                drop.add(t)
        for reg in ("PTR", "LEN"):
            out[(ch, reg)] = [(t, v) for t, v in disk.get((ch, reg), []) if not any(abs(t - offset - d) <= 0.001 for d in drop)]
    return out


def paula_compare(ref_log, disk_log, seconds, clocked=False, stretch=1.0, loop_repeats=False, lost_loops=False):
    """Compare all writes of the first `seconds`. The disk's start-up writes (at most 5 per register) come first."""
    ref, disk = paula_writes(ref_log, False), paula_writes(disk_log, True)
    whole = {k: [(t * stretch, x) for t, x in v] for k, v in ref.items()}
    ref = {k: [(t, x) for t, x in v if t < seconds] for k, v in whole.items()}
    # A player whose audio interrupt repeats the volume (BenDaglish-SID) loses or gains a repeat when interrupts collide.
    # KrisHatlelid writes its note-off (volume 0, period 124) from the CIA handler and from the audio interrupt that can cut
    # into it: once or twice, whichever comes first. So both registers are compared by value changes.
    ref = {k: held(v) if k[1] in HELD else v for k, v in ref.items()}
    if loop_repeats:
        ref, disk = ({k: held([(0, 0)] + v)[1:] for k, v in d.items()} for d in (ref, disk))
    total = sum(len(v) for v in ref.values())

    def differences(offset):
        bad, ptr = [], {}
        played = unheard_loops(whole, disk, offset) if lost_loops else disk
        for key, want in sorted(ref.items()):
            # A channel at volume 0 is silent: whatever the disk writes there before UADE's first write is start-up.
            first = want[0][0] - 0.012 if want else 0
            silent = not any(v for t, v in disk.get((key[0], "VOL"), []) if t - offset < first)
            got = [(t - offset, v) for t, v in played.get(key, []) if t - offset > (max(first, -0.06) if silent else -0.06)]
            best = None
            for skip in range(6):
                miss, now = [], held(got[skip:]) if key[1] in HELD else got[skip:]
                lens = clocked and key[1] == "LEN"
                off = set(clocked_miss([v for _, v in want], [v for _, v in now])) if lens else ()
                for i, (t, v) in enumerate(want):
                    g = now[i] if i < len(now) else (None, None)
                    same = g[0] is not None and abs(g[0] - t) <= 0.012 and (
                        ptr.get(v, g[1]) == g[1] if key[1] == "PTR" else i not in off if lens else v == g[1])
                    if not same:
                        miss.append("AUD%d%s at %.3f s: UADE %s, disk %s at %s" % (key[0], key[1], t, v, g[1], g[0] and "%.3f" % g[0]))
                if best is None or len(miss) < len(best[0]):
                    best = (miss, skip)
            if key[1] == "PTR" and not best[0]:  # one sample address on the disk per UADE address, on all channels
                for i, (_, v) in enumerate(want):
                    if ptr.setdefault(v, got[i + best[1]][1]) != got[i + best[1]][1]:
                        best[0].append("AUD%dPTR: UADE address %d has two disk addresses" % (key[0], v))
            bad += best[0]
        return bad
    starts = {round(disk[k][s][0] - v[0][0], 4) for k, v in ref.items() if v for s in range(6) if s < len(disk.get(k, []))}
    if not total or not starts:
        return {"writes": total, "bad": total, "first": "no Paula writes to compare"}
    bad = min((differences(o) for o in starts), key=len)
    return {"writes": total, "seconds": seconds, "bad": len(bad), "first": bad[0] if bad else None}


def song_ended(ref_log, seconds):
    """All four volumes are 0 in UADE before `seconds` and stay there: the song is over, so no audio DMA is expected later."""
    ref = paula_writes(ref_log, False)
    return all(v and v[-1][1] == 0 and v[-1][0] < seconds for v in (ref.get((ch, "VOL")) for ch in range(4)))


def check(adf, purpose, target, ref, keep_wav, extra="", dump=None, dump_at=2.0, capture=8.0, paula_ref=None):
    work = tempfile.mkdtemp(prefix="adfbc-")
    name = os.path.basename(adf)
    cfg, wav = os.path.join(work, "run.uae"), os.path.join(work, "rec.wav")
    open(cfg, "w").write("config_description=%s\nfloppy0=%s\n" % (purpose, os.path.abspath(adf)) + COMMON + CFG[target] + "".join(kv + "\n" for kv in extra.split(";") if kv))
    p = subprocess.Popen([FORK, "-f", cfg, "-G", "--log"], stdout=open(wav + ".log", "w"), stderr=subprocess.STDOUT,
                         env=dict(os.environ, UPROUGH_CIALOG=wav + ".paula") if paula_ref else None)
    r = {"adf": name, "target": target, "pid": p.pid, "time": time.strftime("%Y-%m-%d %H:%M:%S")}
    try:
        sock = own_socket(p.pid)
        r["socket"] = sock
        if not sock:
            raise RuntimeError("no IPC socket for pid %d" % p.pid)
        # IPC replies are served from the frame loop, so the first reply proves emulation runs (>6 s under load).
        ipc(sock, "READ_MEM\t1024\t4", timeout=60)
        time.sleep(1)
        lsof = subprocess.run("lsof -p %d | grep -i '[.]adf$'" % p.pid, shell=True, capture_output=True, text=True).stdout.strip()
        r["lsof"] = lsof
        print("pid %d  lsof: %s" % (p.pid, lsof or "(NOT INSERTED)"), flush=True)
        if not lsof:
            raise RuntimeError("ADF not open in the emulator pid")
        ipc(sock, "AUDIO_RECORD\t" + wav)
        now = (lambda: emulated_seconds(wav + ".paula")) if paula_ref else time.time
        t0, tplay, crumb = time.time(), None, b""
        while tplay or time.time() - t0 < 90:  # after PLAY, run on for --capture s
            c = rd(sock, 0x400, 4).to_bytes(4, "big")
            if c != crumb:
                crumb = c; print("%.1f s crumb %r" % (time.time() - t0, c), flush=True)
            if c in CRASH_CRUMBS:
                r["crash"] = c.decode(); r["crash_pc"] = "%08x" % rd(sock, 0x40E, 4); break
            if c == b"PLAY" and tplay is None:
                tplay = time.time(); r["play_s"] = round(tplay - t0, 1); from_ = now()
            if tplay and now() - from_ > capture:
                break
            if tplay and time.time() - tplay > 4 * capture:  # a loaded Mac, or a disk that stopped
                raise RuntimeError("only %.1f of %.0f emulated seconds in %.0f s" % (now() - from_, capture, 4 * capture))
            time.sleep(0.2)
        r["dmaconr"] = []
        if dump and (tplay or "crash" in r):  # a crash dump shows uade_regs / the stack at the fault
            time.sleep(max(0, (tplay or time.time()) + dump_at - time.time()))
            ipc(sock, "PAUSE")
            for spec in dump.split(","):
                addr, ln = (int(x, 0) for x in spec.split(":"))
                out = os.path.join(os.path.dirname(wav), "dump_%x_%x.bin" % (addr, ln))
                with open(out, "wb") as fh:
                    fh.write(dump_mem(sock, addr, ln, os.path.dirname(wav)))
                print("dump", out, flush=True); r.setdefault("dumps", []).append(out)
            ipc(sock, "RESUME")
        if tplay:
            for _ in range(6):
                r["dmaconr"].append("%04X" % rd(sock, 0xDFF002, 2)); time.sleep(0.7)
        r["rec_reply"] = ipc(sock, "AUDIO_RECORD\toff"); time.sleep(0.5)
        if r["rec_reply"].endswith("bytes=0"):  # Paula only generates samples when the host audio device opened
            log = open(wav + ".log", errors="replace").read()
            raise RuntimeError("recording empty (0 bytes)" + ("; emulator: " + log[log.find("Failed to open"):].split("\n")[0] if "Failed to open" in log else ""))
        mono, sr, per = wav_stats(wav)
        r["peak_rms_per_s"] = per
        if ref:
            r["ref_delta"] = ref_delta(mono, sr, ref)
        if paula_ref:
            time.sleep(1)  # let the emulator write its log buffer out
            r["paula"] = paula_compare(paula_ref, wav + ".paula", max(1, capture - 2), name in CLOCKED_LENGTHS,
                                       UADE_FRAME if name in VBLANK_TICKED else 1.0, name in LOOP_REPEATS, name in LOST_LOOPS)
        ended = paula_ref and r["paula"]["writes"] and not r["paula"]["bad"] and song_ended(paula_ref, r["paula"]["seconds"])
        dma = ended or any(int(x, 16) & 0xF for x in r["dmaconr"])
        loud = len(per) >= 3 and all(s["peak"] > 200 for s in per[-3:])
        # With --ref the tune may end before the window: judge by per-second envelope corr (>= 0.95 wherever the reference has audio).
        cs = [c for c in (r.get("ref_delta") or {}).get("corr_per_s", []) if c is not None]
        ok = (bool(cs) and min(cs) >= 0.95) if ref else loud
        why = [m for c, m in (
            (tplay, "no PLAY crumb within 90 s"),
            ("crash" not in r, "crash %s at pc %s" % (r.get("crash"), r.get("crash_pc"))),
            (dma, "no audio DMA bit in DMACONR polls %s" % r["dmaconr"]),
        ) if not c]
        if ref and not ok:
            allc = r["ref_delta"]["corr_per_s"]
            why.append("min per-second corr %s at s%d < 0.95" % (min(cs), allc.index(min(cs))) if cs else "no judged second in the reference")
        elif not ref and not ok:
            why.append("last 3 s peak %s, need > 200 each" % [s["peak"] for s in per[-3:]])
        if paula_ref and r["paula"]["bad"]:
            why.append("%d of %d Paula writes differ, first: %s" % (r["paula"]["bad"], r["paula"]["writes"], r["paula"]["first"]))
        r["verdict"] = "FAIL" if why else "PASS"
        if why:
            r["fail_reason"] = "; ".join(why)
        if keep_wav:
            r["wav"] = wav
    except Exception as e:  # noqa: BLE001
        r["error"] = str(e); r["verdict"] = "ERROR"; r["fail_reason"] = "error: " + str(e)
    finally:
        p.terminate()
        try:
            p.wait(5)
        except subprocess.TimeoutExpired:
            p.kill(); p.wait()
        if not keep_wav and not dump and os.path.exists(wav):
            os.remove(wav)
        if not keep_wav and os.path.exists(wav + ".paula"):
            os.remove(wav + ".paula")
    return r


def sweep_song(template):
    """The song to compare a disk with: the one it was built with, None when that is not in public/data/songs."""
    if template["adf"] in UADE_SONG:
        return os.path.join(ROOT, UADE_SONG[template["adf"]])
    want = template["provenWith"]
    for d, _, files in os.walk(os.path.join(ROOT, "public", "data", "songs")):
        if want["name"] in files and os.path.getsize(os.path.join(d, want["name"])) == want["bytes"]:
            return os.path.join(d, want["name"])
    return None


def uade_log(song, out, seconds):
    p = subprocess.run(["npx", "tsx", "tools/uade-audit/paula-log.ts", song, out, str(seconds)], cwd=ROOT,
                       capture_output=True, text=True, timeout=300)
    if p.returncode:
        raise RuntimeError("UADE log failed: " + p.stderr.strip()[-300:])


def with_song(adf, template, song, out):
    """A copy of a disk with another module in its slot, under the same file name."""
    disk, mod = bytearray(open(adf, "rb").read()), open(song, "rb").read()
    slot, length = template["moduleSlot"], template["moduleLengthWord"]
    if len(mod) > slot["maxBytes"]:
        raise RuntimeError("%s does not fit the module slot" % song)
    disk[slot["diskOffset"]:slot["diskOffset"] + len(mod)] = mod
    disk[length["diskOffset"]:length["diskOffset"] + length["bytes"]] = len(mod).to_bytes(length["bytes"], length["endian"])
    path = os.path.join(out, os.path.basename(adf))
    with open(path, "wb") as fh:
        fh.write(disk)
    return path


def sweep(todo, templates, res, purpose, capture):
    for name in todo:
        t = templates[name]
        log = os.path.join(tempfile.gettempdir(), "adfbc-ref-%d.log" % os.getpid())
        adf, copies = os.path.join(ROOT, "public", "amiga-adf", name), tempfile.mkdtemp(prefix="adfbc-copy-")
        try:
            song = sweep_song(t)
            if song:
                uade_log(song, log, capture + 4)
            if name in UADE_SONG:
                adf = with_song(adf, t, song, copies)
            run = lambda: check(adf, "%s %s" % (purpose, name[:-4]), t["target"],
                                None, False, capture=capture, paula_ref=log)
            r = (run() if song else
                 {"adf": name, "verdict": "NOSONG", "fail_reason": "song %s is not in public/data/songs" % t["provenWith"]["name"]})
            if r["verdict"] == "ERROR":  # the emulator stopped answering, which says nothing about the disk
                print("%s: %s, second try" % (name, r["fail_reason"]), flush=True)
                r = run()
        except (RuntimeError, subprocess.TimeoutExpired) as e:
            r = {"adf": name, "verdict": "NOREF", "fail_reason": str(e)[:400]}
        finally:
            if os.path.exists(log):
                os.remove(log)
            shutil.rmtree(copies, ignore_errors=True)
        r["sha256"] = t["adfSha256"]
        res[name] = r
        json.dump(res, open(RESULTS, "w"), indent=1)
        print("VERDICT %s %s %s %s" % (name, r["verdict"], r.get("paula") or "", r.get("fail_reason") or ""), flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("adf", nargs="*")
    ap.add_argument("--sweep", type=int, help="check the next N manifest disks that have no register comparison yet")
    ap.add_argument("--purpose", required=True, help="window title, e.g. 'DEViLBOX ADF agent N: boot check'")
    ap.add_argument("--target", choices=sorted(CFG))
    ap.add_argument("--ref", help="UADE.wasm reference WAV (single ADF)")
    ap.add_argument("--paula-ref", help="UADE register log from tools/uade-audit/paula-log.ts (single ADF)")
    ap.add_argument("--only", help="ADF base name (with or without .adf)")
    ap.add_argument("--failed", action="store_true", help="re-run only rows that are not PASS")
    ap.add_argument("--manifest", default=MANIFEST, help="manifest.json to read targets from (e.g. a scratch rebuild copy)")
    ap.add_argument("--cfg-extra", default="", help="extra uae config lines, ';'-separated, appended last (e.g. cycle_exact=false)")
    ap.add_argument("--dump", help="addr:len[,addr:len] chip/fast RAM to save (hex ok) at PLAY+--dump-at s, emulator paused; files kept next to the WAV")
    ap.add_argument("--dump-at", type=float, default=2.0)
    ap.add_argument("--keep-wav", action="store_true")
    ap.add_argument("--capture", type=float, default=8.0, help="seconds to keep recording after the PLAY crumb (e.g. song length + 15 for a loop check)")
    a = ap.parse_args()
    res = json.load(open(RESULTS)) if os.path.exists(RESULTS) else {}
    templates = {t["adf"]: t for t in json.load(open(a.manifest))["templates"].values()}
    man = {k: t["target"] for k, t in templates.items()}
    if a.sweep:
        names = [a.only.replace(".adf", "") + ".adf"] if a.only else sorted(templates)
        done = lambda n: res.get(n, {}).get("sha256") == templates[n]["adfSha256"] and res[n]["verdict"] in (("PASS",) if a.failed else ("PASS", "FAIL", "NOSONG", "NOREF"))
        todo = [n for n in names if a.only or not done(n)]
        print("%d disks left, checking %d" % (len(todo), min(a.sweep, len(todo))), flush=True)
        return sweep(todo[:a.sweep], templates, res, a.purpose, max(a.capture, 14))
    for adf in a.adf:
        name = os.path.basename(adf)
        if os.path.basename(os.path.dirname(os.path.abspath(adf))).lower().endswith(".adf"):
            sys.exit("parent dir must not be named *.adf: " + adf)
        if a.only and a.only.replace(".adf", "") != name.replace(".adf", ""):
            continue
        old = res.get(name, {}).get("verdict")
        if a.failed and old == "PASS":
            continue
        if not a.only and not a.failed and old == "PASS":
            print("skip %s (PASS recorded)" % name); continue
        target = a.target or man.get(name, "a500")
        r = check(adf, a.purpose, target, a.ref, a.keep_wav, a.cfg_extra, a.dump, a.dump_at, a.capture, a.paula_ref)
        res[name] = r
        os.makedirs(os.path.dirname(RESULTS), exist_ok=True)
        json.dump(res, open(RESULTS, "w"), indent=1)
        print(json.dumps({k: v for k, v in r.items() if k != "peak_rms_per_s"}), flush=True)
        if r.get("ref_delta"):
            print("corr per s:", r["ref_delta"].get("corr_per_s"), "overall", r["ref_delta"].get("corr_overall"))
        print("peak/rms per s:", [(s["peak"], s["rms"]) for s in r.get("peak_rms_per_s", [])])
        print("VERDICT %s %s%s" % (name, r["verdict"], (" (%s)" % r["fail_reason"]) if r.get("fail_reason") else ""))


if __name__ == "__main__":
    main()
