import { describe, it, expect } from 'vitest';
import { migrateSavedProject, CURRENT_SCHEMA } from '../index';

describe('schema 28 -> 29 (ChopRegion.sampleOffset.segments)', () => {
  it('is schema 29 or later', () => {
    expect(CURRENT_SCHEMA).toBeGreaterThanOrEqual(29);
  });

  it('loads a schema 28 chop record unchanged: no segments means every 9xx slice plays from the source', () => {
    const sampleOffset = { offsets: [[0, 0], [1, 8]], sliceRows: [2, 2] };
    const project = { schemaVersion: 28, patterns: [{ chopRegion: { sourceInstrumentId: 5, instrumentIds: [5, 5], sampleOffset } }] };
    const before = structuredClone(project.patterns);
    migrateSavedProject(project, 28);
    expect(project.schemaVersion).toBe(CURRENT_SCHEMA);
    expect(project.patterns).toEqual(before);
    expect(project.patterns[0].chopRegion.sampleOffset).not.toHaveProperty('segments');
  });
});
