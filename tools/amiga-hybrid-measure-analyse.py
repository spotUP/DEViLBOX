#!/usr/bin/env python3.11
"""Read a recording of "Measure 2 output.adf" (tools/amiga-hybrid-measure-disks.py) and print what the line output does.

  python3.11 tools/amiga-hybrid-measure-analyse.py recording.wav [--channel left|right|both]
  python3.11 tools/amiga-hybrid-measure-analyse.py --self-test      a made recording with known faults must give them back

WAV from 44100 Hz, 16, 24 or 32 bit, mono or stereo (both = the two channels added). Finds the marker at the start and at the
end, takes the clock difference between recorder and Amiga out, and prints per tone the signal against everything else from
20 Hz to 13 kHz, the level steps and the corner of the output filter. The order of the tests comes from the disk builder.
Needs numpy and scipy.
"""
import argparse, importlib.util, os, sys
import numpy as np
from scipy import signal
from scipy.io import wavfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("measure_disks", os.path.join(ROOT, "tools/amiga-hybrid-measure-disks.py"))
disks = importlib.util.module_from_spec(spec)
spec.loader.exec_module(disks)
CLOCK, LOW, HIGH = disks.CLOCK, 20, 13000
db = lambda ratio: 10 * np.log10(max(ratio, 1e-30))


def played(step, first, n, fs, levels=None):
    """What Paula puts out: n samples at rate fs from `first` seconds after the start of the step. Each value is held for
    a period; a sample is the exact mean over its time."""
    v = step["levels"] if levels is None else levels
    at = (first + np.arange(n + 1) / fs) * CLOCK / step["period"]
    total = np.concatenate([[0], np.cumsum(v)]).astype(float)
    turns, rest = np.divmod(np.maximum(at, 0), len(v))
    return np.diff(turns * total[-1] + np.interp(rest, np.arange(len(v) + 1), total)) / np.diff(at)


def read(path, channel):
    fs, x = wavfile.read(path)
    if fs < 44100:
        sys.exit("The recording has %d Hz; 44100 or more is needed." % fs)
    x = x.astype(float) / (float(np.iinfo(x.dtype).max) if x.dtype.kind == "i" else 1.0)
    if x.ndim > 1:
        x = {"left": x[:, 0], "right": x[:, 1], "both": x[:, :2].mean(1)}[channel]
    return fs, x


def find(x, pattern, start, stop):
    """Place of the pattern in x[start:stop], to a part of a sample, and how much of the sound there is the pattern."""
    part = x[max(0, start):stop]
    if len(part) < len(pattern):
        return None, 0
    c = signal.fftconvolve(part, pattern[::-1], "valid")
    power = np.sqrt(np.maximum(signal.fftconvolve(part ** 2, np.ones(len(pattern)), "valid"), 1e-12) * (pattern ** 2).sum())
    size = np.abs(c)
    i = int(size.argmax())
    a, b, d = (size[max(i - 1, 0)], size[i], size[min(i + 1, len(size) - 1)])
    return max(0, start) + i + (0.5 * (a - d) / (a - 2 * b + d) if a - 2 * b + d else 0), size[i] / power[i]


def bins(part, fs):
    w = signal.windows.kaiser(len(part), 20)
    return np.abs(np.fft.rfft((part - part.mean()) * w)) ** 2 / (w ** 2).sum() / len(part) * 2, fs / len(part)


def tone_against_rest(part, freq, fs, held=False):
    p, width = bins(part, fs)
    f = np.arange(len(p)) * width
    if held:  # the values themselves, one per period: holding them takes this from high tones
        p = p * np.sinc(f / fs) ** 2
    tone = np.abs(f - freq) < 8 * width
    return p[tone].sum(), p[(f >= LOW) & (f <= HIGH) & ~tone].sum()


def band_level(part, fs):
    p, width = bins(part, fs)
    f = np.arange(len(p)) * width
    return p[(f >= LOW) & (f <= HIGH)].sum()


def analyse(fs, x, out=print):
    steps = disks.running_order()
    first, last = steps[0], steps[-1]
    span = last["start"] - first["start"]
    patterns = [signal.lfilter(*signal.butter(2, 300, "high", fs=fs), played(s, 0, int(0.41 * fs), fs)) for s in (first, last)]
    y = signal.lfilter(*signal.butter(2, 300, "high", fs=fs), x)
    begin, sure = find(y, patterns[0], 0, len(y) - int((span - 1) * fs))
    if begin is None or sure < 0.5:
        sys.exit("The start marker is not in this recording, or the recording ends before the last test (%d seconds are needed)." % (last["end"] + 1))
    want = begin + span * fs
    end, sure2 = find(y, patterns[1], int(want - 0.3 * fs), int(want + 0.3 * fs) + len(patterns[1]))
    if end is None or sure2 < 0.5:
        sys.exit("The end marker is not in this recording.")
    true_fs = (end - begin) / span
    res = {"drift_ppm": (true_fs / fs - 1) * 1e6, "tones": [], "levels": [], "clipped": float(np.abs(x).max()) > 0.99}
    out("Start marker at %.3f s, sure %.2f; end marker sure %.2f; recorder clock against Amiga clock %+.1f ppm" % (begin / fs, sure, sure2, res["drift_ppm"]))
    if res["clipped"]:
        out("WARNING: the recording reaches its limit. Record again with a lower input level.")

    def cut(step, skip=0.35, tail=0.1):
        a, b = (int(begin + (step["start"] + s) * true_fs) for s in (skip, step["end"] - step["start"] - tail))
        return x[a:b], a

    # Gain: the loudest plain tone of period 124 against the values in the disk.
    loud = next(s for s in steps if s["kind"] == "tone" and s["level"] > 5000)
    power, _ = tone_against_rest(cut(loud)[0], loud["freq"], true_fs)
    gain = np.sqrt(2 * power) / loud["level"]  # of full scale per 14-bit step
    out("One 14-bit step is %.3g of the recorder's full scale" % gain)

    silences = [s for s in steps if s["kind"] == "silence"]
    out("\nSilence, 20 Hz to 13 kHz, in 14-bit steps (effective value)")
    for s in silences:
        res[s["name"]] = np.sqrt(band_level(cut(s)[0], true_fs)) / gain
        out("  %-44s %8.3f" % (s["name"], res[s["name"]]))

    out("\nTone against everything else, 20 Hz to 13 kHz%s%10s%10s" % (" " * 8, "measured", "ideal"))
    for s in steps:
        if s["kind"] != "tone":
            continue
        t, rest = tone_against_rest(cut(s)[0], s["freq"], true_fs)
        # The same bytes in a Paula without faults, which is what the format alone allows.
        coarse = (s["levels"] >> 6) << 6 if s["split"] == "coarse" else s["levels"]
        ideal = tone_against_rest(np.tile(coarse, 8), s["freq"], CLOCK / s["period"], held=True)
        res["tones"].append((s["name"], db(t / rest), db(ideal[0] / ideal[1])))
        out("  %-52s %7.1f dB %6.1f dB" % res["tones"][-1])

    # A square wave from a to b: the size of its first tone. Only the shape of the filter near 511 Hz is in the reference,
    # and that is the same for every step, so the largest step is the scale.
    out("\nLevel steps, against the step 0 to 4096%s%10s%12s%10s" % (" " * 4, "wanted", "measured", "error"))
    sized = []
    for s in steps:
        if s["kind"] == "level":
            part, _ = cut(s)
            f = CLOCK / s["period"] / len(s["levels"])
            sized.append((s, np.sqrt(tone_against_rest(part, f, true_fs)[0])))
    scale = next(v for s, v in sized if s["b"] == 4096) / 4096
    for s, v in sized:
        want = abs(s["b"] - s["a"])
        res["levels"].append((s["name"], want, v / scale))
        out("  %-40s %10d %11.3f %+8.2f %%" % (s["name"], want, v / scale, (v / scale / want - 1) * 100))

    for s in steps:
        if s["kind"] != "sweep":
            continue
        part, at = cut(s, 0, 0)
        ref = signal.resample_poly(played(s, (at - begin) / true_fs - s["start"], len(part) * 8, true_fs * 8), 1, 8)
        lag, _ = find(np.pad(part, 200), ref[:-400], 0, None)
        moved = lag - 200
        n = len(part)
        f = np.fft.rfftfreq(n, 1 / true_fs)
        X, Y = np.fft.rfft(ref), np.fft.rfft(part - part.mean())
        curve = {}
        for c in (30, 50, 100, 200, 500, 1000, 2000, 3000, 4000, 5000, 6000, 8000, 10000, 12000, 13000):
            m = (f > c / 1.09) & (f < c * 1.09)
            curve[c] = 10 * np.log10((np.abs(Y[m]) ** 2).sum() / (np.abs(X[m]) ** 2).sum())
        zero = curve[1000]
        fine = np.geomspace(1000, 13400, 160)
        response = np.array([10 * np.log10((np.abs(Y[m]) ** 2).sum() / (np.abs(X[m]) ** 2).sum()) - curve[200]
                             for m in ((f > c / 1.05) & (f < c * 1.05) for c in fine)])
        below = np.nonzero(response < -3.0103)[0]
        corner = float(fine[below[0]]) if len(below) else None
        res[s["name"]] = corner
        out("\n%s: level against 1000 Hz (moved %.1f samples)" % (s["name"], moved))
        out("  " + "  ".join("%d Hz %+.1f" % (c, v - zero) for c, v in curve.items()))
        out("  3 dB corner, against 200 Hz: " + ("%.0f Hz" % corner if corner else "above 13 kHz"))
    return res


def self_test():
    """A Paula whose low channel is 5 % too strong, a one pole filter at 7000 Hz (3200 Hz with the light filter), noise of a
    known size, another recording level and a clock that is 43 ppm fast."""
    steps, rng = disks.running_order(), np.random.default_rng(1)
    fs, ppm, gain, noise, lead, strong = 48000, 43.0, 9e-5, 0.8, 3.217, 1.05
    over, real = 8, 48000 * (1 + 43.0 / 1e6)
    total = int((lead + steps[-1]["end"] + 1) * fs) * over
    x = np.zeros(total)
    for s in steps:
        if s["levels"] is None:
            continue
        a, b = (int((lead + t) * real * over) for t in (s["start"], s["end"]))
        low = np.zeros_like(s["levels"]) if s["split"] == "coarse" else s["levels"] & 63
        x[a:b] = played(s, a / (real * over) - lead - s["start"], b - a, real * over, ((s["levels"] >> 6) << 6) + strong * low)
    normal = signal.lfilter(*signal.butter(1, 7000, fs=real * over), x)
    led = signal.lfilter(*signal.butter(1, 3200, fs=real * over), x)
    s = next(s for s in steps if s["filter"])
    a, b = (int((lead + t) * real * over) for t in (s["start"], s["end"]))
    normal[a:b] = led[a:b]
    x = signal.resample_poly(normal, 1, over)
    # white noise whose part from 20 Hz to 13 kHz is `noise` steps
    x += rng.normal(0, noise * np.sqrt(fs / 2 / (HIGH - LOW)), len(x))
    res = analyse(fs, gain * x)
    # What the noise and the strong low channel leave of a tone. Of the error 13 kHz of the 14.3 kHz that period 124 has pass,
    # less what the held values and the filter take from high tones; that share is about 0.6.
    tones = {n: v for n, v, _ in res["tones"]}
    small = next(s for s in steps if s["kind"] == "tone" and s["split"] == "plain")
    v = np.tile(small["levels"], 4)
    left = (v >> 6 << 6) + strong * (v & 63)
    fault = tone_against_rest(left.astype(float), small["freq"], CLOCK / 124)
    droop = lambda f: 1 / (1 + (f / 7000) ** 2)
    expect = db(fault[0] * droop(small["freq"]) / (fault[1] * 0.6 + noise ** 2))
    levels = {n: v for n, _, v in res["levels"]}
    checks = [("clock difference, ppm", res["drift_ppm"], ppm, 1.0), ("silence, steps", res["Silence, sound on"], noise, 0.05),
              ("small tone, dB", tones[small["name"]], expect, 0.6),
              ("step 0 to 63", levels["Level step, 0 to 63"], 63 * strong, 0.2), ("step 63 to 64", levels["Level step, 63 to 64"], abs(64 - 63 * strong), 0.2),
              ("step 0 to 512", levels["Level step, 0 to 512"], 512, 1.5),
              ("filter corner, Hz", res["Sweep, light filter off"], 7000, 200), ("light filter corner, Hz", res["Sweep, light filter on"], 3200, 100)]
    bad = 0
    print("\nSelf-test: put in and read back")
    for name, got, put, room in checks:
        ok = got is not None and abs(got - put) <= room
        bad += not ok
        print("  %-5s %-26s put in %9.3f  read %9.3f  allowed +-%g" % ("ok" if ok else "WRONG", name, put, got or 0, room))
    return bad


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("wav", nargs="?")
    ap.add_argument("--channel", choices=("left", "right", "both"), default="both")
    ap.add_argument("--self-test", action="store_true")
    a = ap.parse_args()
    if a.self_test:
        sys.exit(1 if self_test() else 0)
    if not a.wav:
        ap.error("a recording or --self-test")
    analyse(*read(a.wav, a.channel))
