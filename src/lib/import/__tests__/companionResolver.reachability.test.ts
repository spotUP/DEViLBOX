import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The resolver is REACHED from every load path — one test per door.
 *
 * "Only TFMX loads, and only when both files are dropped by hand"
 * (2026-09-22): the MCP server had a rule table, the file browser a
 * four-pair table, a folder drop nothing. Each door now asks
 * `resolveCompanions`, and the old tables are gone so they cannot drift back.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf-8');

describe('companion discovery reaches the resolver', () => {
  it('MCP load_file: lists the directory and asks the resolver; the rule table is gone', () => {
    const server = read('server/src/mcp/mcpServer.ts');
    expect(server).toContain("from '../../../src/lib/import/companionResolver'");
    expect(server).toContain('const resolved = resolveCompanions(filename, listing);');
    expect(server).toContain('await listDirectoryForCompanions(dir, filename)');
    expect(server).not.toContain("['mdat.', 'smpl.'], ['smpl.', 'mdat.'],");
    expect(server).not.toContain("const suffixCompanions = ['.nt', '.as', '.l', '.n'];");
  });

  it('file browser and jukebox: one shared fetch that asks the resolver; the four-pair table is gone', () => {
    // U2.5 (333e95e73): acquireSource.ts is the one caller of gatherCompanions;
    // the file browser and openSong (the jukebox's door) go through it.
    const nav = read('src/components/dialogs/useFileNavigation.ts');
    expect(nav).toContain("import { acquireNeighbourCompanions } from '@/lib/song/acquireSource';");
    expect(nav).not.toContain('COMPANION_PREFIXES');
    expect(nav).not.toContain('resolveCompanions(');
    const jukebox = read('src/components/jukebox/JukeboxPanel.tsx');
    expect(jukebox).not.toContain('gatherCompanions(');
    expect(jukebox).not.toContain('resolveCompanions(');
    const acquire = read('src/lib/song/acquireSource.ts');
    expect(acquire).toContain('await gatherCompanions(name, dir, bytes)');
    const fetcher = read('src/lib/import/companionFetch.ts');
    expect(fetcher).toContain('resolveCompanions(filename, listing, head)');
    expect(fetcher).toContain('resolveCompanions(filename, fresh, head)');
  });

  it('folder drop: asks the resolver over the dropped names, keeping everything only when it names nothing', () => {
    const app = read('src/App.tsx');
    expect(app).toContain('pickCompanionsFromDrop(mainFile, companions)');
    const helpers = read('src/lib/import/companionDrop.ts');
    expect(helpers).toContain('resolveCompanions(');
    expect(helpers).toContain('listingFromRelativePaths(');
  });

  it('lone-file drop: a failed load names the file the format expects', () => {
    const app = read('src/App.tsx');
    expect(app).toContain('expectedCompanionNames(file.name)');
  });
});
