/**
 * CheeseCutter always started reSID as 6581: the model stored in the .ct file and the SID Settings
 * chip model never reached the engine, and the bridge had no live model switch.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

import { ccSidModel } from '@/engine/cheesecut/CheeseCutterEngine';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useCheeseCutterStore } from '@/stores/useCheeseCutterStore';

const root = resolve(__dirname, '../../../..');

/** Parameter count of each EMSCRIPTEN_KEEPALIVE export in the bridge. */
function bridgeArity(): Map<string, number> {
  const src = readFileSync(resolve(root, 'cheesecutter-wasm/src/cc_bridge.cpp'), 'utf8');
  const out = new Map<string, number>();
  for (const m of src.matchAll(/EMSCRIPTEN_KEEPALIVE\s+[\w\s*]+?\b(cc_\w+)\s*\(([^)]*)\)/g)) {
    const params = m[2].trim();
    out.set(m[1], params === '' || params === 'void' ? 0 : params.split(',').length);
  }
  return out;
}

describe('CheeseCutter SID chip model', () => {
  afterEach(() => {
    useSettingsStore.setState({ sidChipModel: 'auto' });
    useCheeseCutterStore.setState({ sidModel: 0 });
  });

  it('every worklet cwrap passes as many arguments as the C export takes, and the model switch exists', () => {
    const worklet = readFileSync(resolve(root, 'public/cheesecutter/CheeseCutter.worklet.js'), 'utf8');
    const arity = bridgeArity();
    const wraps = [...worklet.matchAll(/cwrap\('(cc_\w+)',\s*[^,]+,\s*\[([^\]]*)\]/g)];
    const mismatched = wraps
      .map(([, name, args]) => ({ name, js: args.trim() === '' ? 0 : args.split(',').length, c: arity.get(name) }))
      .filter((w) => w.js !== w.c);
    expect(mismatched).toEqual([]);
    expect(arity.get('cc_set_sid_model')).toBe(1);
    expect(worklet).toMatch(/case 'setSidModel'/);
  });

  it('auto plays the file model, a forced SID Settings model wins', () => {
    useCheeseCutterStore.setState({ sidModel: 1 });
    expect(ccSidModel()).toBe(1);
    useSettingsStore.setState({ sidChipModel: '6581' });
    expect(ccSidModel()).toBe(0);
    useSettingsStore.setState({ sidChipModel: '8580' });
    useCheeseCutterStore.setState({ sidModel: 0 });
    expect(ccSidModel()).toBe(1);
  });
});
