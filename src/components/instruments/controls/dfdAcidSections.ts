import type { DfdAcidGroup } from '../curves/dfdAcidCurves';

/** DFD's own pages; every live parameter of DFD_ACID_PARAMS sits in exactly one (checked by dfdAcidCurves.test.ts) */
export const DFD_ACID_SECTIONS: { title: string; group: DfdAcidGroup; keys: string[] }[] = [
  { title: 'Sound', group: 'sound', keys: ['cutoff', 'res', 'envmod', 'decay', 'accent', 'glide', 'tone', 'vcadecay', 'tune', 'oct', 'quality', 'volume'] },
  { title: 'Voice', group: 'voice', keys: ['voice', 'wave', 'pw', 'sub', 'noise', 'detune', 'pdrop', 'pdec', 'width'] },
  { title: 'Dirty', group: 'dirty', keys: ['drive', 'drive2', 'fold', 'growl', 'vowel', 'crush_on', 'crush_bits', 'crush_rate', 'crush_mix', 'ring_on', 'ring_freq', 'ring_mix'] },
  { title: 'Effects', group: 'fx', keys: ['dyn_on', 'dyn_rate', 'dyn_depth', 'dyn_res', 'pump_on', 'pump', 'stut_on', 'stut_len', 'mod_on', 'mod_type', 'mod_rate', 'mod_depth', 'mod_fb', 'mod_mix', 'comp_on', 'comp_thr', 'comp_ratio', 'comp_make', 'dly_on', 'dly_time', 'dly_fb', 'dly_tone', 'dly_mix', 'dly_ping', 'rev_on', 'rev_size', 'rev_damp', 'rev_mix', 'bpm'] },
];

export const DFD_ACID_CREDIT = 'DFD ACID ENGINE by drophlex (GPL-3.0)';
