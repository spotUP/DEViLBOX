import { describe, it, expect } from 'vitest';
import { draftsPageFor, isDraftsPage } from '../draftsFlag';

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
});
