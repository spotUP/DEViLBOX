/**
 * jsSID keeps its host routing across pause + resume.
 *
 * Bug: JSSIDEngine.play() rewired the ScriptProcessor into DEViLBOX's splitter, but
 * resume() calls jsSID.playcont(), which connected the node straight to the context
 * destination: after pause + resume the SID skipped master FX and the meter.
 * Runs the real public/deepsid/jsSID-modified.js.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { JSSIDEngine } from '../engines/JSSIDEngine';

const DESTINATION = { name: 'destination' };
const connections: unknown[] = [];

class StubAudioContext {
  sampleRate = 44100;
  state = 'running';
  destination = DESTINATION;
  createScriptProcessor() {
    return { connect(t: unknown) { connections.push(t); }, disconnect() {}, onaudioprocess: null };
  }
  createChannelSplitter() { return { connect() {}, disconnect() {} }; }
  createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let jsSIDModule: any;

beforeAll(() => {
  vi.stubGlobal('AudioContext', StubAudioContext);
  const code = readFileSync(join(__dirname, '../../../../public/deepsid/jsSID-modified.js'), 'utf8');
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  jsSIDModule = { jsSID: new Function(`${code}\nreturn jsSID;`)() };
});

describe('jsSID resume keeps the host routing', () => {
  it('pause + resume reconnects to the host graph, never the bare destination', async () => {
    const data = new Uint8Array(readFileSync(join(__dirname, '../../../lib/sid/__tests__/fixtures', 'Commando.sid')));
    const ctx = new StubAudioContext() as unknown as AudioContext;
    const output = { name: 'host output' } as unknown as AudioNode;
    const engine = new JSSIDEngine(data, { chipModel: '6581' });
    await engine.init(jsSIDModule, ctx);
    await engine.play(ctx, output);

    connections.length = 0;
    engine.pause();
    engine.resume();

    expect(connections.length).toBeGreaterThan(0);
    expect(connections).not.toContain(DESTINATION);
  });
});
