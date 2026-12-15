import { describe, it, expect, beforeEach } from 'vitest';
import { useGTUltraStore, chipEngineId, chipEngineFromId } from '../useGTUltraStore';
import { GTUltraEngine } from '../../engine/gtultra/GTUltraEngine';

describe('GT Ultra chip engine (SID / SID3) reaches the worklet', () => {
  let posted: unknown[];
  beforeEach(() => {
    posted = [];
    // real setEngine, fake transport: proves the store -> engine -> worklet message shape
    const engine = Object.create(GTUltraEngine.prototype) as GTUltraEngine;
    (engine as unknown as { post: (m: unknown) => void }).post = (m) => { posted.push(m); };
    useGTUltraStore.setState({ engine, chipEngine: 'sid' });
  });

  it('new state starts on SID (D1)', () => {
    expect(useGTUltraStore.getInitialState().chipEngine).toBe('sid');
  });

  it('SID3 posts gt_set_engine 1, SID posts 0', () => {
    const s = useGTUltraStore.getState();
    s.setChipEngine('sid3');
    expect(useGTUltraStore.getState().chipEngine).toBe('sid3');
    s.setChipEngine('sid');
    expect(posted).toEqual([{ type: 'setEngine', engine: 1 }, { type: 'setEngine', engine: 0 }]);
  });

  it('DevilSID posts gt_set_engine 2 and the engine number maps back (the .sng load path)', () => {
    useGTUltraStore.getState().setChipEngine('devilsid');
    expect(posted).toEqual([{ type: 'setEngine', engine: 2 }]);
    expect(chipEngineFromId(chipEngineId('devilsid'))).toBe('devilsid');
    expect([0, 1, 2].map(chipEngineFromId)).toEqual(['sid', 'sid3', 'devilsid']);
  });
});
