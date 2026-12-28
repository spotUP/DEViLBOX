import { describe, it, expect } from 'vitest';
import { draftLook, draftsPageFor, isDraftsPage } from '../draftsFlag';

describe('drafts flag', () => {
  it('is off by default and the page is absent without it', () => {
    for (const search of ['', '?quiet', '?djLook=daw', '?draft=gf1']) {
      expect(isDraftsPage(search)).toBe(false);
      expect(draftsPageFor(search)).toBeNull();
    }
  });

  it('gives the page with ?drafts', () => {
    expect(isDraftsPage('?quiet&drafts')).toBe(true);
    expect(draftsPageFor('?quiet&drafts')).not.toBeNull();
  });

  it('names a draft look only with ?draft-look', () => {
    expect(draftLook('?quiet&drafts')).toBeNull();
    expect(draftLook('?quiet&draft-look=protracker-room')).toBe('protracker-room');
  });
});
