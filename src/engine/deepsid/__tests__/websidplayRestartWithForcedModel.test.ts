/**
 * websidplay starts again after a start that forced the chip model or clock.
 *
 * Bug (SF2-RESTART-ABORT, 2026-12-14): websidplay + SID Settings chip model 6581/8580: first play sounds, stop +
 * play is silent with "Failed to start C64SIDEngine: abort(3)". websidplay.wasm (no source in the repo, read from
 * its disassembly): emu_load_file frees the previous SidTune and resets both overrides to -1, but libsidplayfp's
 * player keeps pointing at the freed tune; emu_set_subsong then applies the config, and Player::config only returns
 * early when it equals the last applied one. A forced model on the previous start makes it differ, the player walks
 * the freed tune and aborts. The fake adapter below models exactly that state machine.
 */
import { describe, it, expect, vi } from 'vitest';
import { ScriptNodePlayerEngine } from '../engines/ScriptNodePlayerEngine';

/** websidplay.wasm's adapter state: the two overrides, the config the player last applied, and whether its tune is freed. */
function fakeWebsidplay() {
  const s = { model: -1, ntsc: -1, applied: '-1/-1', tuneFreed: false, loads: 0 };
  const applyConfig = () => {
    const cfg = `${s.model}/${s.ntsc}`;
    if (cfg === s.applied) return;
    if (s.tuneFreed) throw 'abort(3). Build with -s ASSERTIONS=1 for more info.';
    s.applied = cfg;
  };
  const adapter = {
    setSID6581(v: number) { s.model = v; applyConfig(); },
    setNTSC(v: number) { s.ntsc = v; applyConfig(); },
    Module: { ccall: () => { applyConfig(); } },
  };
  const player = {
    _initByUserGesture() {}, setVolume() {}, pause() {},
    _prepareTrackForPlayback() {
      if (s.loads++ > 0) s.tuneFreed = true; // emu_load_file: delete the old tune ...
      s.model = -1; s.ntsc = -1;             // ... and reset the overrides
      applyConfig();                         // emu_set_subsong
      s.tuneFreed = false;                   // engine->load(new tune)
      return true;
    },
  };
  return { s, adapter, player };
}

function engineOn(wasm: ReturnType<typeof fakeWebsidplay>, type: 'websidplay' | 'websid', config: ConstructorParameters<typeof ScriptNodePlayerEngine>[2]) {
  const engine = new ScriptNodePlayerEngine(new Uint8Array(4), type, config);
  Object.assign(engine, { player: wasm.player, adapter: wasm.adapter });
  return engine;
}

describe('websidplay restart after a forced chip model or clock', () => {
  vi.stubGlobal('window', {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const ctx = {} as AudioContext;

  it('plays, stops and plays again with a forced model, on the same engine and on a new one', async () => {
    const wasm = fakeWebsidplay();
    const first = engineOn(wasm, 'websidplay', { forceChipModel: '8580' });
    await first.play(ctx);
    expect(wasm.s.applied).toBe('0/-1');
    first.stop();
    await first.play(ctx);
    first.stop();
    const second = engineOn(wasm, 'websidplay', { forceChipModel: '6581', forceClock: 'NTSC' });
    await second.play(ctx);
    expect(wasm.s.applied).toBe('1/1');
    second.stop();
    await engineOn(wasm, 'websidplay', {}).play(ctx); // back to auto
    expect(wasm.s.applied).toBe('-1/-1');
  });

  it('leaves WebSID alone: its emu_set_6581 takes 0 or 1 only', async () => {
    const wasm = fakeWebsidplay();
    const set = vi.spyOn(wasm.adapter, 'setSID6581');
    await engineOn(wasm, 'websid', { forceChipModel: '8580' }).play(ctx);
    expect(set.mock.calls).toEqual([[0]]);
  });
});
