"""Check the parts of the 303 demo song specs against the acid rules. Usage: python3 tools/check-303-demo-specs.py [--alt | --own] [spec names]"""
import glob, json, os, re, sys

own = '--own' in sys.argv
alt = own or '--alt' in sys.argv
names = [a for a in sys.argv[1:] if a not in ('--alt', '--own')]
allowed = set()
for line in open('thoughts/spot/303-sounds-in-tune.md').read().split('## Do not use')[0].splitlines():
    allowed.update(re.findall(r'[A-Z]\w+/[A-Za-z0-9 \[\]-]+[A-Za-z0-9\]]', line))
specs = {os.path.basename(f)[:-5]: json.load(open(f)) for f in sorted(glob.glob(f"tools/{'303-own-songs' if own else '303-demo-songs-alt' if alt else '303-demo-songs'}/*.json"))}
figures, shapes, bad = {}, {}, 0
for name, spec in specs.items():
    faults, parts = [], spec['parts']
    if len(parts) > 3: faults.append('more than three parts')
    if not alt and not any(p['kind'] == 'bass' for p in parts): faults.append('no bass part')
    known = {s['name'] for s in spec['sections']}
    for p in parts:
        if 'play' not in p:
            faults.append(p['sound'] + ' has no play'); continue
        figure = '/'.join(v for voices in p['play'].values() for v in voices)
        if figure in figures: faults.append(f"{p['sound']} has the figure of {figures[figure]}")
        figures[figure] = name
        if spec.get('keepParts'): continue
        if p['sound'] not in allowed: faults.append(p['sound'] + ' is not on the list')
        for section, voices in p['play'].items():
            if section not in known: faults.append(f'{section} is not a section')
            steps = [[s for s in v.split() if s != '|'] for v in voices]
            steps = [[t for s in v for t in s.split('|') if t] for v in steps]
            if any(len(v) not in (16, 32) and len(v) % 64 for v in steps): faults.append(f"{p['sound']} in {section}: voice length")
            pitches = {t.split(':')[0] for v in steps for t in v if re.match('[A-G]', t)}
            if p['kind'] in ('bass', 'melody') and len(pitches) > (4 if p['kind'] == 'bass' else 2): faults.append(f"{p['sound']} plays a tune in {section}")
            bars = {' '.join(v[k:k + 16]) for v in steps for k in range(0, len(v), 16)}
            if p['kind'] == 'melody' and sum(1 for b in bars if re.search('[A-G]', b)) > 2: faults.append(f"{p['sound']} does not repeat in {section}")
    if own:
        if spec.get('source') or any(not l.get('sheet') for l in spec['lines']): faults.append('a line is not our own sheet')
    if alt:
        shape = str([s['bars'] for s in spec['sections']])
        if shape in shapes: faults.append(f'same section lengths as {shapes[shape]}')
        shapes[shape] = name
        # At least four knob moves in the song are played by hand: points with uneven steps, not one straight sweep.
        rides = [k for s in spec['sections'] for v in s.get('voices', []) for k in v.get('knobs', {}).values()]
        if sum(isinstance(k, list) and isinstance(k[0], list) for k in rides) < 4: faults.append('fewer than four knob moves with points')
        if names and name not in names: continue
        bad += bool(faults)
        print(name, 'OK' if not faults else '; '.join(faults))
        continue
    solo, cutoff = 0, 0
    for sec in spec['sections']:
        ride = sec.get('knobs', {}).get('cutoff', cutoff)
        ride = ride if isinstance(ride, list) else [ride]
        cutoff = ride[-1]
        alone = not any(re.search('[A-G]', v) for p in parts for v in p.get('play', {}).get(sec['name'], []))
        if sec['line'] is not None and alone and max(ride) >= 0.6: solo += sec['bars']
    if solo < 8 and not spec.get('keepParts'): faults.append(f'only {solo} bars of open 303 with drums alone')
    if names and name not in names: continue
    bad += bool(faults)
    print(name, 'OK' if not faults else '; '.join(faults))
sys.exit(bool(bad))
