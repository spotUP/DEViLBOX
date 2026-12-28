/**
 * Scratch census (2026-12-05, DUB-PERSONA-COVERAGE): fires per moveId for every
 * persona, seeds 1-6, intensity 0.35 + 0.6, 8-channel ROLES and a 4-channel set.
 * Prints a persona x move table; asserts nothing beyond "ran".
 */
import { describe, it, expect } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { AUTO_DUB_PERSONAS } from '../AutoDubPersonas';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import type { ChannelRole } from '@/bridge/analysis/MusicAnalysis';
import { performFires, ROLES } from './autoDubCensus';

const ROLES4: ChannelRole[] = ['percussion', 'bass', 'skank', 'lead'];

describe('Auto Dub coverage census', () => {
  it('prints fires per persona x move', () => {
    const moveFiles = readdirSync(join(__dirname, '../moves')).filter(f => f.endsWith('.ts') && !f.startsWith('_')).map(f => f.replace(/\.ts$/, ''));
    const personas = Object.keys(AUTO_DUB_PERSONAS) as AutoDubPersonaId[];
    const table = new Map<string, Map<string, number>>();
    for (const p of personas) {
      const row = new Map<string, number>();
      for (const roles of [ROLES, ROLES4]) for (const intensity of [0.35, 0.6]) for (let seed = 1; seed <= 6; seed++) {
        for (const f of performFires(p, seed, intensity, roles)) row.set(f.moveId, (row.get(f.moveId) ?? 0) + 1);
      }
      table.set(p, row);
    }
    const allMoves = new Set<string>(moveFiles);
    for (const row of table.values()) for (const m of row.keys()) allMoves.add(m);
    const moves = [...allMoves].sort();
    const lines = ['move | ' + personas.join(' | ') + ' | total', '---|' + personas.map(() => '---').join('|') + '|---'];
    for (const m of moves) {
      const cells = personas.map(p => table.get(p)?.get(m) ?? 0);
      lines.push(`${m} | ${cells.join(' | ')} | ${cells.reduce((a, b) => a + b, 0)}`);
    }
    const totals = personas.map(p => [...(table.get(p)?.values() ?? [])].reduce((a, b) => a + b, 0));
    const distinct = personas.map(p => table.get(p)?.size ?? 0);
    lines.push(`TOTAL | ${totals.join(' | ')} | ${totals.reduce((a, b) => a + b, 0)}`);
    lines.push(`DISTINCT | ${distinct.join(' | ')} | ${moves.filter(m => personas.some(p => table.get(p)?.get(m))).length}`);
    console.log('\nCENSUS (moves dir has ' + moveFiles.length + ' files; ids not in dir are rule-level ids)\n' + lines.join('\n'));
    expect(totals.length).toBe(personas.length);
  });
});
