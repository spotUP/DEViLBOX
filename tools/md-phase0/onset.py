# Note-onset lateness, MAME minus Furnace, from two events.py logs. A note start is a KEYON, or a PSG/NOISE ATT leaving 15.
# Notes pair by nearest time on the same channel within 30 ms. One start point (events.py t0) cannot tell a constant offset
# from lateness, so per channel class (FM, PSG, DAC) the median offset is reported apart and lateness = offset - median;
# worst = largest |lateness|. Usage: onset.py <furnace.ev> <mame.ev> <seconds>
import statistics, sys

def starts(path, T):
    o = {}; att = {}
    for line in open(path):
        t, ch, e, v = line.split(); t = float(t)
        if t > T: break
        if e == 'KEYON': o.setdefault(ch, []).append(t)
        elif e == 'ATT':
            was = att.get(ch, 15); att[ch] = int(v)
            if was == 15 and int(v) < 15: o.setdefault(ch, []).append(t)
    return o

def offsets(F, M):
    cls = {}
    for ch, ts in F.items():
        for a in ts:
            b = min(M.get(ch, []), key=lambda x: abs(x - a), default=None)
            if b is None or abs(b - a) > 0.03: continue
            cls.setdefault('FM' if ch.startswith('FM') else 'DAC' if ch == 'DAC' else 'PSG', []).append((b - a) * 1000)
    return cls

def report(cls):
    out = []
    for c, d in sorted(cls.items()):
        med = statistics.median(d); late = [x - med for x in d]
        out.append(f'onset {c}: n {len(d)} median {med:+.2f} ms mean|late| {sum(map(abs, late)) / len(d):.2f} ms '
                   f'worst {max(late, key=abs):+.2f} ms (raw worst {max(d, key=abs):+.2f})')
    return out

if __name__ == '__main__':
    T = float(sys.argv[3])
    print('\n'.join(report(offsets(starts(sys.argv[1], T), starts(sys.argv[2], T)))))
