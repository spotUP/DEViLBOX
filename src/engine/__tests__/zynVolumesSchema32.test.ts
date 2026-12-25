import { expect, it } from 'vitest';
import { migrateSavedProject } from '@/lib/persistence/migrations';

/** The engine's volume law since schema 32 (zynaddsubfx-wasm/zasfx_bridge.cpp, volumeDb). */
const newDb = (v: number) => 0.8 + (127 * v - 101.6) * 0.625;

const migrated = (instrument: Record<string, unknown>, from: number) => {
  const project = { schemaVersion: from, instruments: [instrument] };
  migrateSavedProject(project, from);
  return project.instruments[0].zynaddsubfx as Record<string, number | undefined>;
};

it('keeps the level of ZynAddSubFX volumes saved before schema 32 (v was v decibels)', () => {
  const zyn = migrated({ zynaddsubfx: { addVolume: 0, subVolume: 0.8, ampAttack: 0.3 } }, 31);
  expect(newDb(zyn.addVolume!)).toBeCloseTo(0, 6);
  expect(zyn.subVolume).toBeCloseTo(0.8, 9);
  expect(zyn.ampAttack).toBe(0.3);
});

it('lets an imported .xiz play its own volume instead of the clamped one that was stored', () => {
  const zyn = migrated({ zynaddsubfxXml: '<xml/>', zynaddsubfx: { addVolume: 1, subVolume: 1, ampAttack: 0.3 } }, 31);
  expect(zyn).toEqual({ ampAttack: 0.3 });
});

it('leaves volumes saved under schema 32 alone', () => {
  expect(migrated({ zynaddsubfx: { addVolume: 0.4 } }, 32)).toMatchObject({ addVolume: 0.4 });
});

/** The engine's voice volume law since schema 32 (voiceDb); 0 is silent. */
const newVoiceDb = (v: number) => (v > 0 ? 1 + 60 * (v - 1) : -Infinity);

it('keeps the level of voice volumes: voice 1 at 0 was heard, voices 2 to 4 at 0 were off', () => {
  const zyn = migrated({ zynaddsubfx: { addVoice1Volume: 0, addVoice2Volume: 0, addVoice3Volume: 0.5, addVoice4Volume: 1 } }, 31);
  expect(newVoiceDb(zyn.addVoice1Volume!)).toBeCloseTo(0, 6);
  expect(zyn.addVoice2Volume).toBe(0);
  expect(newVoiceDb(zyn.addVoice3Volume!)).toBeCloseTo(0.5, 6);
  expect(zyn.addVoice4Volume).toBe(1);
});

it('lets an imported .xiz play its own voice volume where the clamped 0 was stored, and keeps a turned one', () => {
  const zyn = migrated({ zynaddsubfxXml: '<xml/>', zynaddsubfx: { addVoice1Volume: 0, addVoice2Volume: 0.5 } }, 31);
  expect('addVoice1Volume' in zyn).toBe(false);
  expect(newVoiceDb(zyn.addVoice2Volume!)).toBeCloseTo(0.5, 6);
});
