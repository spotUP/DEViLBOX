import re,sys
types=sys.argv[1:]
def edit(p,f):
    s=open(p,encoding='utf8').read(); n=f(s)
    if n!=s: open(p,'w',encoding='utf8').write(n); print('edited',p)
alt='|'.join(types)
line=lambda s: re.sub(rf"^.*(?:'(?:{alt})'|\b(?:{alt}):).*\n",'',s,flags=re.M)
# whole-line files
for p in ['src/types/instrument/base.ts','src/types/instrument/effects.ts','src/stores/instrument/presetOps.ts','src/components/effects/editors/index.tsx','src/engine/InstrumentFactory.ts','src/engine/tone/EffectParameterEngine.ts','src/bridge/analysis/AudioSetInstrumentMap.ts','src/engine/registry/effects/wam.ts','src/constants/factoryPresets/index.ts','src/engine/registry/effects/__tests__/effectPresetCoverage.test.ts','src/engine/factories/effectGainCompensation.ts']:
    if p.endswith('effectGainCompensation.ts'): edit(p,lambda s: re.sub(rf"^  (?:{alt}):.*\n",'',s,flags=re.M))
    else: edit(p,line)
# inline list files
def inline(s):
    s=re.sub(rf"'(?:{alt})', ?",'',s); s=re.sub(rf",\s*'(?:{alt})'(?=\s*\])",'',s); return s
for p in ['src/engine/registry/effects/index.ts','src/engine/registry/sdk/index.ts','src/midi/performance/standalonePages.ts','src/midi/performance/__tests__/drumPadJoystickNames.test.ts','src/midi/performance/__tests__/everySynthHasAKnobPage.test.ts','src/constants/__tests__/synthCategoriesDerived.test.ts','src/components/instruments/controls/WAMControls.tsx','tools/audit-master-fx.ts','tools/fx-preset-audit.ts','src/components/instruments/hardware/__tests__/hardwareViewsKeepTheirTurns.test.tsx']: edit(p,inline)
edit('src/engine/factories/effectGainCompensation.ts',lambda s: re.sub(rf" (?:{alt}): [-+0-9.]+,",'',s))
# object blocks
def blocks(s): return re.sub(rf"  \{{\n    (?:category: 'wam',\n    type|id): '(?:{alt})',\n.*?\n  \}},\n",'',s,flags=re.S)
edit('src/constants/unifiedEffects.ts',blocks); edit('src/engine/registry/sdk/wam.ts',blocks)
edit('src/constants/synthCategories/pluginSynths.ts',lambda s: re.sub(rf"  (?:{alt}): \{{\n.*?\n  \}},\n",'',s,flags=re.S))
edit('src/engine/automation/instrumentFxParams.json',lambda s: re.sub(rf'  "(?:{alt})": \[\n.*?\n  \],\n','',s,flags=re.S))
def runner(s):
    s=re.sub(rf"^  '(?:{alt})': \{{ synthType.*\n",'',s,flags=re.M); s=re.sub(rf"^  '(?:{alt})': \{{\n.*?\n  \}},\n",'',s,flags=re.S|re.M); s=re.sub(rf"^  '(?:{alt})': '\w+',\n",'',s,flags=re.M); return inline(s)
edit('src/test-runner.ts',runner)
def plug(s):
    urls={m.group(1):m.group(2) for m in re.finditer(r"  (WAM\w+): (`[^`]+`),",s)}
    for t in types:
        if t in urls:
            u=re.escape(urls[t]); s=re.sub(rf"  \{{\n    name: '[^']+',\n    url: {u},\n.*?\n  \}},\n",'',s,flags=re.S)
            s=re.sub(rf"  {t}: `[^`]+`,\n",'',s)
    s=re.sub(r"  // ── [^\n]*\n(?=\n?(?:  // ──|\]))",'',s); return re.sub(r"\n{3,}","\n\n",s)
edit('src/constants/wamPlugins.ts',plug)
