import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { HYBRID_CODE_ROWS } from '@/engine/amigahybrid/amigaHybridCommands';
import { AMIGA_HYBRID_COMMANDS, AMIGA_HYBRID_DOC, AMIGA_HYBRID_TOPIC } from '../../../server/src/ai/amigaHybridEffects';

const read = (p: string): string => readFileSync(resolve(__dirname, '../../..', p), 'utf8');

describe('Amiga Hybrid command help topic', () => {
  it('has every command of the player once: 01 to 0E and 10 to 1B', () => {
    expect(AMIGA_HYBRID_COMMANDS.map(([n]) => n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]);
  });
  it('numbers the parameters as the player does', () => {
    expect(AMIGA_HYBRID_DOC).toContain('- 0C bit 1: Filter (filter)');
    expect(AMIGA_HYBRID_DOC).toContain('- 80: Time Left (delay 1)');
    expect(AMIGA_HYBRID_DOC).toContain('- 90: Master Level (output)');
  });
  it('docs file equals the single source, and both servers serve the topic', () => {
    expect(read('docs/formats/amiga-hybrid-effects.md')).toBe(AMIGA_HYBRID_DOC);
    // The code list of the text is the table the grid uses.
    for (const { code, name, command } of HYBRID_CODE_ROWS) expect(AMIGA_HYBRID_DOC).toContain(`- \`${code}\` ${name} (0x${command.toString(16).toUpperCase().padStart(2, '0')}): `);
    for (const server of ['server/src/mcp/mcpServer.ts', 'server/src/ai/freeToolset.ts']) {
      expect(read(server)).toContain('p.topic === AMIGA_HYBRID_TOPIC'.replace('p.', server.includes('mcp') ? 'p.' : 'args?.'));
    }
    expect(AMIGA_HYBRID_TOPIC).toBe('amiga-hybrid-effects');
  });
});
