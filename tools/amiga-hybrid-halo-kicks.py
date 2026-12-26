#!/usr/bin/env python3.11
"""Short kicks for "Cold Static Halo" (tools/amiga-hybrid-showcase-song-2.py), cut from the approved kit's own renderings.

  python3.11 tools/amiga-hybrid-halo-kicks.py        writes tools/amiga-hybrid-drum-kits/cold-static-halo/<name>.s8 and kicks.json

Owner on the long 808 kicks of round 1: "its not short and it doesnt fit". Measured in the mix: that kick stayed within
5 dB of its peak for 270 to 350 ms of a 537 ms beat (the chain clips it to a flat block), so the fade behind it was never
heard as "short". These four are gone within 220 ms, before the bass note two rows (268 ms) after the beat, in the manner
of tight, dry, lo-fi machine drums. No new sound source: every one is the TR-808 kick of the kit hardAcidTechno-tr808
(kick.wav) or this song's long-kick.wav, read at a moving rate (the pitch drop), shaped, clipped or crushed here.
All four have the same level over their first 100 ms (the quietest one peaks at full scale), so one volume byte in the
song serves each. The same input gives the same bytes. The kit folder itself is not written.
"""
import json, os
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

KITS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "amiga-hybrid-drum-kits")
OUT = os.path.join(KITS, "cold-static-halo")
SR, RATE = 48000, 28604  # the kit's .wav rate, the softsynth's mix rate (7151 / 12000 of it)


def load(folder, name):
    rate, x = wavfile.read(os.path.join(KITS, folder, name + ".wav"))
    assert rate == SR and x.ndim == 1
    return x / 32768


def moving(x, seconds, base, extra, settle):
    """Read x at the rate base * (1 + extra * exp(-t / settle)): the pitch starts (1 + extra) times higher and drops."""
    t = np.arange(int(seconds * SR)) / SR
    return np.interp(np.cumsum(base * (1 + extra * np.exp(-t / settle))), np.arange(len(x)), x, right=0)


def fade(y, start, end):
    """Untouched up to start, a cosine squared fall to silence at end (seconds), cut there."""
    t = np.arange(int(end * SR)) / SR
    return y[:len(t)] * np.where(t > start, np.cos(np.pi / 2 * np.clip((t - start) / (end - start), 0, 1)) ** 2, 1)


def kit_short(kick, long):  # the approved kit's kick as it is, ended early
    return resample_poly(fade(kick, 0.10, 0.19), 7151, 12000)


def tight(kick, long):  # 909 manner: a steep pitch drop into a body that dies away at once
    y = moving(kick, 0.19, 0.74, 2.6, 0.008)
    return resample_poly(fade(y * np.exp(-np.arange(len(y)) / SR / 0.065), 0.16, 0.19), 7151, 12000)


def clipped(kick, long):  # the long 808 on C#2, zap in front, driven flat, gated
    y = moving(long, 0.215, 1, 1.6, 0.012)
    return resample_poly(fade(np.tanh(4 * y / abs(y).max()), 0.14, 0.215), 7151, 12000)


def chip(kick, long):  # square wave at a quarter of the mix rate, 16 volume steps down, 4 bit
    y = np.sign(resample_poly(moving(kick, 0.125, 1.5, 1.5, 0.010), 7151, 12000))
    y = np.repeat(y[::4], 4)[:len(y)]
    steps = 15 - np.arange(len(y)) * 16 // len(y)
    return np.round(y * steps / 15 * 7) / 7


KICKS = {"kick-kit-short": kit_short, "kick-tight": tight, "kick-clipped-808": clipped, "kick-chip": chip}


def measure(y):
    """Milliseconds until the 10 ms level stays 20 dB under its peak, and the pitch (whole cycles) early and late."""
    w = int(0.01 * RATE)
    e = np.sqrt(np.convolve(y * y, np.ones(w) / w, "same"))
    gone = (np.nonzero(e > e.max() / 10)[0][-1] + 1) / RATE * 1000
    ups = [i - 1 + y[i - 1] / (y[i - 1] - y[i]) for i in range(1, len(y)) if y[i - 1] < 0 <= y[i]]
    hz = [(a / RATE * 1000, RATE / (b - a)) for a, b in zip(ups, ups[1:]) if RATE / (b - a) < 1000]
    return round(gone), [round(float(h)) for ms, h in hz[:2]], [round(float(h), 1) for ms, h in hz if ms > 40][:1], [round(float(h), 1) for ms, h in hz[-2:-1]]


if __name__ == "__main__":
    kick, long = load("hardAcidTechno-tr808", "kick"), load("cold-static-halo", "long-kick")
    hits = {name: make(kick, long) for name, make in KICKS.items()}
    hits = {name: y / abs(y).max() for name, y in hits.items()}
    rms = {name: float(np.sqrt((y[:RATE // 10] ** 2).mean())) for name, y in hits.items()}
    report = {"made": "python3.11 tools/amiga-hybrid-halo-kicks.py", "rate": RATE, "rms100": round(min(rms.values()), 4), "hits": {}}
    for name, y in hits.items():
        y = y * min(rms.values()) / rms[name]
        data = np.clip(np.round(y * 127), -127, 127).astype(np.int8).tobytes()
        with open(os.path.join(OUT, name + ".s8"), "wb") as f:
            f.write(data)
        gone, first, body, last = measure(y)
        report["hits"][name] = {"bytes": len(data), "ms": round(len(data) / RATE * 1000), "goneMs": gone, "peak": int(abs(y).max() * 127 + 0.5),
                                "firstHz": first, "bodyHz": body, "lastHz": last}
        print(name, report["hits"][name])
    with open(os.path.join(OUT, "kicks.json"), "w") as f:
        f.write(json.dumps(report, indent=1) + "\n")
