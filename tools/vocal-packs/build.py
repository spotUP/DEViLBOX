#!/usr/bin/env python3.11
"""Cut the Chicago House Vocals packs from their sources, driven by cuts.json.

    python3.11 tools/vocal-packs/build.py            # build what is missing or older than cuts.json
    python3.11 tools/vocal-packs/build.py --force    # rebuild everything
    python3.11 tools/vocal-packs/build.py --only Higher

To correct a cut: edit its start/end (seconds in the source) in cuts.json and run again.
Each cut starts and ends on a zero crossing with a short fade; nothing else is added
(no reverb, no delay). Output: mono 16-bit 44.1 kHz WAV, peak at or under -1 dBFS,
plus manifest.json (name + duration) that src/constants/samplePacks.ts reads.
Needs ffmpeg, numpy, scipy.
"""
import json, os, subprocess, sys
import numpy as np
import scipy.io.wavfile as wavfile
import scipy.signal as sg

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
CUTS = os.path.join(HERE, 'cuts.json')
SR_IN, SR_OUT = 48000, 44100
PEAK = 10 ** (-1.3 / 20)      # ceiling, a little under -1 dBFS for rounding
TARGET_RMS = 10 ** (-19 / 20)  # level of the voiced part of each cut


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR_IN), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, dtype=np.float32).astype(np.float64)
    b, a = sg.butter(2, 70 / (SR_IN / 2), 'high')  # rumble only: the voices have nothing below 70 Hz
    return sg.filtfilt(b, a, x)


def zero_cross(x, i, back_first):
    """Nearest sign change within 1 ms of i."""
    span = SR_IN // 1000
    for step in ([-1, 1] if back_first else [1, -1]):
        for k in range(span):
            j = i + step * k
            if 1 <= j < len(x) and (x[j - 1] <= 0 <= x[j] or x[j - 1] >= 0 >= x[j]):
                return j
    return i


def cut(x, c):
    a = zero_cross(x, int(round(c['start'] * SR_IN)), True)
    b = zero_cross(x, int(round(c['end'] * SR_IN)), False)
    y = x[a:b].copy()
    soft = c['kind'] == 'breath'
    fin, fout = (int(SR_IN * 0.020), int(SR_IN * 0.030)) if soft else (int(SR_IN * 0.001), int(SR_IN * 0.006))
    y[:fin] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(fin) / fin)
    y[-fout:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(fout) / fout)
    return sg.resample_poly(y, 147, 160)


def voiced_rms(y):
    n = SR_OUT // 50
    frames = y[:len(y) // n * n].reshape(-1, n)
    r = np.sqrt((frames ** 2).mean(axis=1))
    loud = r[r > r.max() * 0.1]
    return float(np.sqrt((loud ** 2).mean()))


def main():
    force = '--force' in sys.argv
    only = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else None
    packs = json.load(open(CUTS))['packs']
    for pack_id, pack in packs.items():
        out_dir = os.path.join(ROOT, 'public/data/samples/packs', pack_id)
        os.makedirs(out_dir, exist_ok=True)
        names = [c['file'] for c in pack['cuts']]
        assert len(set(n.lower() for n in names)) == len(names), f'{pack_id}: duplicate file name'
        todo = [c for c in pack['cuts'] if (only is None or only in c['file']) and (
            force or only is not None or not os.path.exists(os.path.join(out_dir, c['file']))
            or os.path.getmtime(os.path.join(out_dir, c['file'])) < os.path.getmtime(CUTS))]
        if todo:
            x = decode(os.path.expanduser(pack['source']))
            # breaths get the pack's usual gain, not their own: levelling a breath to a word makes it a roar
            gains = {}
            cuts_y = {c['file']: cut(x, c) for c in pack['cuts']}
            for c in pack['cuts']:
                y = cuts_y[c['file']]
                if c['kind'] != 'breath':
                    gains[c['file']] = min(TARGET_RMS / voiced_rms(y), PEAK / np.abs(y).max())
            usual = float(np.median(list(gains.values())))
            for c in todo:
                y = cuts_y[c['file']]
                y = y * min(gains.get(c['file'], usual), PEAK / np.abs(y).max())
                assert np.abs(y).max() <= PEAK + 1e-9 and abs(y[0]) < 0.01 and abs(y[-1]) < 0.01, c['file']
                wavfile.write(os.path.join(out_dir, c['file']), SR_OUT, np.round(y * 32767).astype(np.int16))
        # files this tool made earlier that left the cut list
        old = os.path.join(out_dir, 'manifest.json')
        if os.path.exists(old):
            for e in json.load(open(old)):
                if e['name'] not in names and os.path.exists(os.path.join(out_dir, e['name'])):
                    os.remove(os.path.join(out_dir, e['name']))
        manifest = []
        for n in names:
            sr, d = wavfile.read(os.path.join(out_dir, n))
            assert sr == SR_OUT and d.dtype == np.int16 and d.ndim == 1, n
            manifest.append({'name': n, 'duration': round(len(d) / sr, 3)})
        with open(old, 'w') as f:
            json.dump(manifest, f, indent=2)
            f.write('\n')
        print(f'{pack_id}: {len(todo)} cut, {len(names)} listed')


if __name__ == '__main__':
    main()
