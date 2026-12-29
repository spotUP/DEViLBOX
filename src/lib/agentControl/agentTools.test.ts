import { describe, expect, it } from 'vitest';
import { AGENT_TOOLS, agentCallRefusal } from './agentTools';

const bytes = (s: string): string => btoa(s);

describe('what a paired agent may call', () => {
  it('blocks script, command, file, upload and forwarding tools, and any unknown tool', () => {
    for (const name of ['evaluate_script', 'execute_command', 'batch', 'play_fur', 'dj_load_file', 'export_wav', 'export_native',
      'share_song', 'open_share', 'set_instrument_sample', 'voice_to_notes', 'hard_reload', 'a_new_tool', 'constructor']) {
      expect(AGENT_TOOLS.has(name), name).toBe(false);
      expect(agentCallRefusal(name, {}), name).toMatch(/Blocked/);
    }
  });

  it('lets ordinary edits through', () => {
    expect(agentCallRefusal('set_cell', { patternIndex: 0, row: 0, note: 49 })).toBeNull();
    expect(agentCallRefusal('create_instrument', { config: { name: 'Bass', synthType: 'TB303', filter: { type: 'lowpass' } } })).toBeNull();
    expect(agentCallRefusal('set_project_metadata', { description: 'https://example.com' })).toBeNull();
  });

  it('blocks settings that hold script, an address or a prototype key at any depth', () => {
    const refused: Array<Record<string, unknown>> = [
      { config: { superCollider: { params: [] } } },
      { config: { synthType: 'SuperCollider' } },
      { config: { synthType: 'WAM' } },
      { config: { wam: { moduleUrl: 'x' } } },
      { config: { effects: [{ parameters: { impulseURL: 'x' } }] } },
      { config: { sample: { source: 'https://evil.example/a.wav' } } },
      { config: { a: ['javascript:1'] } },
      { config: { source: 'ht\ttps://evil.example/a.wav' } },
      { config: { source: '\u0001https://evil.example/a.wav' } },
      { config: { source: '//evil.example/a.wav' } },
      { config: { source: '/\\evil.example/a.wav' } },
      { config: { synthType: 'WAMTinySynth' } },
      { effectType: 'WAMPitchShifter' },
      { effects: [{ category: 'wam', type: 'WAMPitchShifter' }] },
      { configKey: 'superCollider', updates: {} },
      JSON.parse('{"config":{"__proto__":{"x":1}}}') as Record<string, unknown>,
    ];
    for (const params of refused) expect(agentCallRefusal('update_instrument', params), JSON.stringify(params)).toMatch(/Blocked/);
  });

  it('loads library bytes, but no path, project file or zip file', () => {
    const data = bytes('M.K.');
    expect(agentCallRefusal('load_file', { filename: 'a.mod', data, subsong: 0, companionFiles: { 'a.smp': data } })).toBeNull();
    for (const params of [
      { path: '/etc/passwd' },
      { filename: 'a.mod' },
      { filename: 'a.mod', data, path: '/a' },
      { filename: 'a.DBX', data },
      { filename: 'a.uprough-song.json', data },
      { filename: 'a.mod', data: bytes('PK\x03\x04') },
      { filename: 'a.mod', data: ` ${bytes('PK\x03\x04')}` },
      { filename: 'a.mod', data, companionFiles: { 'b.dbx': data } },
    ]) expect(agentCallRefusal('load_file', params), JSON.stringify(params)).toMatch(/Blocked/);
  });
});
