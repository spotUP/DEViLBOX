import { it, vi } from 'vitest';
import { loadCorpusSong } from './classifierCorpus';
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
const SONGS = (process.env.DUMP_SONGS ?? '').split('|').filter(Boolean);
it('dump', async () => {
  const { classifySongRoles, ownerLabelsFor } = await import('../ChannelNaming');
  const { analyzeSong } = await import('../songAnalyzer');
  for (const path of SONGS) {
    const song = await loadCorpusSong(path);
    const lookup = new Map(song.instruments.map((i) => [i.id, i]));
    const order = song.songPositions ?? [];
    const roles = classifySongRoles(song.patterns, lookup, order);
    const a = analyzeSong(song.patterns, order, lookup, ownerLabelsFor(lookup));
    const before = a.timeline.map((secs) => { const w = new Map<string, number>(); for (const x of secs) if (x.role !== 'silent') w.set(x.role, (w.get(x.role) ?? 0) + x.toOrder - x.fromOrder + 1); let b = 'silent', n = 0; for (const [r, k] of w) if (k > n) { n = k; b = r; } return b; });
    console.log(`== ${path.split('/').pop()}: ${JSON.stringify(roles)} now=${JSON.stringify(a.channelRoles)} firstSeen=${JSON.stringify(before)}`);
    if (process.env.DUMP_PARTS) for (const [k, v] of a.parts) {
      const u = v.usage;
      console.log(`  part ${k} "${v.name}" ${v.role}/${v.harmonyKind ?? ''} on=${u.onsets} p=${u.pitches} reg=${u.register.toFixed(0)} step=${u.stepwise.toFixed(2)} leap=${u.leaps.toFixed(2)} dens=${u.density.toFixed(2)} onB=${u.onBeat.toFixed(2)} offB=${u.offBeat.toFixed(2)} arp=${u.arpeggio.toFixed(2)} sc=${JSON.stringify(Object.fromEntries(Object.entries(v.scores).map(([r, s]) => [r, +s.toFixed(2)])))} ev=${v.evidence.map((e) => e.source + (e.note ? ':' + e.note : '')).join('; ')}`);
    }
  }
});
