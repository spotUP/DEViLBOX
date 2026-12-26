// @vitest-environment node
/**
 * Census probe (PRESETS-FULL-POTENTIAL): per chip, what each preset sounds like and which knobs the engine hears.
 * Prints only, and only when asked: CHIP_PRESET_PROBE=1, with PROBE_ONLY=<stem,stem> for some chips.
 * Results of 2026-12-25: thoughts/shared/research/preset-potential-chips-2026-12-25.md
 */
import { describe, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({
    get currentTime() { return (globalThis as unknown as { __workletClock: number }).__workletClock; },
    createGain: () => ({ connect: () => {}, gain: { value: 1 } }),
  }),
}));
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { MAME_CHIP_PRESETS } from '@constants/mameChipPresets';
import { AstrocadeSynth } from '@engine/astrocade/AstrocadeSynth';
import { ES5503Synth } from '@engine/es5503/ES5503Synth';
import { SN76477Synth } from '@engine/sn76477/SN76477Synth';
import { SNKWaveSynth } from '@engine/snkwave/SNKWaveSynth';
import { TIASynth } from '@engine/tia/TIASynth';
import { TMS36XXSynth } from '@engine/tms36xx/TMS36XXSynth';
import { UPD931Synth } from '@engine/upd931/UPD931Synth';
import { UPD933Synth } from '@engine/upd933/UPD933Synth';
import { VASynthSynth } from '@engine/vasynth/VASynthSynth';
import { YMF271Synth } from '@engine/ymf271/YMF271Synth';
import { YMOPQSynth } from '@engine/ymopq/YMOPQSynth';
import { apart, type Chip, crossingsPerSecond, loudest, mockChipStart, peak, renderChip } from './chipPresetRender';

mockChipStart();

const CHIPS: Chip[] = [
  { synthType: 'MAMETMS36XX', stem: 'TMS36XX', make: () => new TMS36XXSynth() },
  { synthType: 'MAMESNKWave', stem: 'SNKWave', make: () => new SNKWaveSynth() },
  { synthType: 'MAMEES5503', stem: 'ES5503', make: () => new ES5503Synth() },
  { synthType: 'MAMEUPD933', stem: 'UPD933', make: () => new UPD933Synth() },
  { synthType: 'MAMETIA', stem: 'TIA', make: () => new TIASynth() },
  { synthType: 'MAMEVASynth', stem: 'VASynth', make: () => new VASynthSynth() },
  { synthType: 'MAMEYMF271', stem: 'YMF271', make: () => new YMF271Synth() },
  { synthType: 'MAMEYMOPQ', stem: 'YMOPQ', make: () => new YMOPQSynth() },
  { synthType: 'MAMEAstrocade', stem: 'Astrocade', make: () => new AstrocadeSynth() },
  { synthType: 'MAMESN76477', stem: 'SN76477', make: () => new SN76477Synth() },
  { synthType: 'MAMEUPD931', stem: 'UPD931', make: () => new UPD931Synth() },
].filter((c) => !process.env.PROBE_ONLY || process.env.PROBE_ONLY.split(',').includes(c.stem));

describe.skipIf(!process.env.CHIP_PRESET_PROBE)('chip preset census probe', () => {
  for (const chip of CHIPS) {
    it(chip.stem, async () => {
      const lines: string[] = [`=== ${chip.synthType}`];
      try {
        const presets = MAME_CHIP_PRESETS.filter((p) => p.synthType === chip.synthType);
        const sounds: Array<{ name: string; left: Float32Array }> = [];
        for (const p of presets) {
          const { left, right } = await renderChip(chip, p.parameters as Record<string, unknown>);
          sounds.push({ name: p.name!, left });
          lines.push(`P ${p.name} | level ${Math.max(loudest(left), loudest(right)).toFixed(3)} | peak ${Math.max(peak(left), peak(right)).toFixed(3)} | Hz ${crossingsPerSecond(left).toFixed(0)}`);
        }
        const alike: string[] = [];
        sounds.forEach((a, i) => sounds.slice(i + 1).forEach((b) => { const d = apart(a.left, b.left); if (d < 0.3) alike.push(`${a.name}/${b.name} ${d.toFixed(2)}`); }));
        lines.push(`ALIKE ${alike.length} of ${sounds.length * (sounds.length - 1) / 2}: ${alike.slice(0, 8).join('; ')}`);
        const base = (presets[0]?.parameters ?? {}) as Record<string, unknown>;
        const plain = (await renderChip(chip, base)).left;
        for (const def of CHIP_SYNTH_DEFS[chip.synthType].parameters) {
          if (typeof def.min !== 'number' || typeof def.max !== 'number' || def.type === 'text') continue;
          const low = (await renderChip(chip, { ...base, [def.key]: def.min })).left;
          const high = (await renderChip(chip, { ...base, [def.key]: def.max })).left;
          const level = loudest(high) / Math.max(1e-9, loudest(low));
          lines.push(`K ${def.key} ${def.min}..${def.max} | apart ${apart(low, high).toFixed(2)} | level ratio ${level.toFixed(2)} | from preset ${apart(plain, high).toFixed(2)}/${apart(plain, low).toFixed(2)} | Hz ${crossingsPerSecond(low).toFixed(0)}->${crossingsPerSecond(high).toFixed(0)}`);
        }
      } catch (error) {
        lines.push(`FAILED ${String(error)}`);
      }
      console.log(lines.join('\n'));
    }, 300000);
  }
});
