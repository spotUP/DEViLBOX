/**
 * More SuperCollider SynthDef presets, from licensed sources other than SCLOrkSynths.
 * Each source header names its URL, author and licence. Every def compiled through
 * /api/sc/compile before it was added. Generated list; SC_PRESETS in scPresets.ts appends it.
 */

import type { SCPreset } from './scPresets';

export const SC_PRESETS_EXTRA: SCPreset[] = [
  {
    name: 'sawpulse',
    category: 'Bass',
    subcategory: 'Acid',
    credit: 'Bjorn Westergard',
    tags: ['pitched'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/acidy.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\sawpulse, { |out, freq = 440, gate = 0.5, plfofreq = 6, mw = 0, ffreq = 2000, rq = 0.3, freqlag = 0.05, amp = 1|
    var sig, plfo, fcurve;
    plfo = SinOsc.kr(plfofreq, mul:mw, add:1);
    freq = Lag.kr(freq, freqlag * Rand(1,8)) * plfo * 0.25;
    fcurve = EnvGen.kr(Env.adsr(0.1, 0.1, 0.4, 0.2), gate);
    fcurve = (fcurve - 1).madd(0.7, 1) * ffreq;
    sig = SinOsc.ar(freq*[1.001,3/2,1/2.001,1/4,1/2,3.001/2,1], phase: SinOsc.ar(1/2).range(0.1,2) * SinOsc.ar(freq*2) + (SinOsc.ar(freq*3) * XLine.ar(3,0.001,0.1)));
    sig = RLPF.ar(sig, fcurve / 2, 0.8)
        * EnvGen.kr(Env.adsr(0.01, 0.2, 0.8, 1), gate, doneAction:2)
        * amp;
    Out.ar(out, Splay.ar(sig * 2, 1));
}).add;`,
  },
  {
    name: 'doomp',
    category: 'Bass',
    subcategory: 'Sub',
    credit: 'Bjorn Westergard',
    tags: ['pitched'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/doomp.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\doomp,{|sustain = 1, freq|
var tone,mod;
freq = freq.cpsmidi + LFNoise2.ar(20, mul: 0.2);
freq = freq.midicps * [1,1.001];
mod = SinOsc.ar(freq*2, mul: 0.3) * XLine.ar(2,1/1000,sustain/3);
mod = mod + SinOsc.ar(freq, mul: 0.1);
tone = SinOsc.ar(freq, phase: mod);
tone = tone * SinOsc.ar(freq*5).range(XLine.ar(1,1/200,sustain/2),1);
tone = tone * SinOsc.ar(freq*2).range(XLine.ar(1,1/2,sustain),1);
tone = tone * XLine.ar(1,1/100000,sustain,doneAction:2);
Out.ar(0, tone * 0.6);
}).add;`,
  },
  {
    name: 'bass',
    category: 'Bass',
    subcategory: 'Synth',
    credit: 'jy (Spacelab exercise)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/pieces/spacelab.scd
// Author: jy (Spacelab exercise)
// Licence: GPL-3.0
SynthDef(\\bass, { | out=0 gate=1 freq |
		var aEnv, fEnv, osc, flt;
		aEnv = EnvGen.kr(Env.asr(0, 1, 1), gate, doneAction: 2);
		fEnv = EnvGen.kr(Env.perc(0, 3), levelScale: 6000);
		osc = Mix([Saw.ar(freq * [1, 1.005]), Pulse.ar(freq / 2, 0.5)]);
		flt = LPF.ar(osc, fEnv + 100, aEnv);
		Out.ar(out, flt);
	}).add;`,
  },
  {
    name: 'bassfoundation',
    category: 'Bass',
    subcategory: 'Synth',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\bassfoundation,{|out= 0 freq = 440 amp = 0.1 gate=1 cutoff= 1000 rq=0.5 pan=0.0|

	var osc, filter, env, filterenv;

	osc = Saw.ar(freq);

	filterenv = EnvGen.ar(Env.adsr(0.0,0.5,0.2,0.2),gate,doneAction:2);
	filter =  RLPF.ar(osc,cutoff*filterenv+100,rq);

	env = EnvGen.ar(Env.adsr(0.01,0.0,0.9,0.05),gate,doneAction:2);

	Out.ar(out,Pan2.ar(filter*env*amp*2,pan));

}).add;`,
  },
  {
    name: 'basshighend',
    category: 'Bass',
    subcategory: 'Synth',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\basshighend,{|out= 0 freq = 440 amp = 0.1 gate=1 cutoff= 3000 rq=0.1 drive = 2.0 pan=0.0|

	var osc, filter, env, filterenv;
	var ab;

	//osc = Mix(VarSaw.ar(freq*[0.25,1,1.5],Rand(0.0,1.0)!3,0.9,[0.5,0.4,0.1]));
	osc = Mix(Saw.ar(freq*[0.25,1,1.5],[0.5,0.4,0.1]));
	//osc = Mix(DPW4Saw.ar(freq*[0.25,1,1.5],[0.5,0.4,0.1]));
	filterenv = EnvGen.ar(Env.adsr(0.0,0.5,0.2,0.2),gate,doneAction:2);
	filter =  RLPF.ar(osc,cutoff*filterenv+100,rq);

 	//distortion
 	//filter = filter.distort.softclip;

	ab = abs(filter);
 	filter = (filter*(ab + drive)/(filter ** 2 + (drive - 1) * ab + 1));

	//remove low end
	filter = BLowShelf.ar(filter,300,1.0,-12);
	//dip at 1600Hz
	filter = BPeakEQ.ar(filter,1600,1.0,-6);

	env = EnvGen.ar(Env.adsr(0.01,0.0,0.9,0.05),gate,doneAction:2);

	Out.ar(out,Pan2.ar(filter*env*amp*2,pan));

}).add;`,
  },
  {
    name: 'dxkPortBass',
    category: 'Bass',
    subcategory: 'Synth',
    credit: 'Derek Kwan',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkPitched.scd
// Author: Derek Kwan
// Licence: GPL-3.0
//thor magnusson's portbass
SynthDef(\\dxkPortBass, { |out = 0, freq = 440, gate = 1, amp = 0.5, slideTime = 0.17, ffreq = 1100, width = 0.15,
        detune = 1.005, preamp = 4, pan = 0|
    var    sig,
        env = Env.adsr(0.01, 0.3, 0.4, 0.1);
	freq = Lag.kr(freq, slideTime);
    sig = Mix(VarSaw.ar([freq, freq * detune], 0, width, preamp)).distort
        * EnvGen.kr(env, gate, doneAction: 2);
    sig = LPF.ar(sig, ffreq);
	sig = Pan2.ar(sig, pan, amp);
    Out.ar(0, sig);
}).add;`,
  },
  {
    name: 'fatvelocitybass',
    category: 'Bass',
    subcategory: 'Synth',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'noise', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\fatvelocitybass,{|out= 0 freq = 440 amp = 0.1 gate=1 cutoff= 12000 rq=0.25 lagTime=0.01 pan = 0.0|

	var lfo, osc, filter, env;

	var basefreq =  ((freq.lag(lagTime).cpsmidi)+[0,11.95,31.03]).midicps;

	osc = Saw.ar(basefreq,[0.5,0.4,0.1]); //+PinkNoise.ar(Line.kr(1.0,0,0.03));

	env = EnvGen.ar(Env.adsr(0.01,1.0,1.0,0.25),gate,doneAction:2);

	filter = BLowPass4.ar(osc,100+((amp.squared)*(freq+cutoff)),rq);

	Out.ar(out,Pan2.ar(Mix(filter)*env*amp*0.8,pan));

}).add;`,
  },
  {
    name: 'moogbasstone',
    category: 'Bass',
    subcategory: 'Synth',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
//no use of gate, fixed length
SynthDef(\\moogbasstone,{|out= 0 freq = 440 amp = 0.1 gate=1 cutoff= 1000 gain=2.0 lagamount = 0.01 pan=0.0|

	var osc, filter, env, filterenv;

	osc = Mix(VarSaw.ar(freq.lag(lagamount)*[1.0,1.001,2.0],Rand(0.0,1.0)!3,Rand(0.5,0.75)!3,0.33));

	//alternative: richer source: see moogbasstone2 below
	//osc = Mix(Pulse.ar(freq.lag(lagamount)*[1.0,1.001,2.0],Rand(0.45,0.5)!3,0.33));

	filterenv = EnvGen.ar(Env.adsr(0.2,0.0,1.0,0.2),gate,doneAction:2);
	filter =  MoogFF.ar(osc,cutoff*(1.0+(0.5*filterenv)),gain);

	env = EnvGen.ar(Env.adsr(0.001,0.3,0.9,0.2),gate,doneAction:2);

	Out.ar(out,Pan2.ar((0.7*filter+(0.3*filter.distort))*env*amp*1.5,pan));

}).add;`,
  },
  {
    name: 'moogbasstone2',
    category: 'Bass',
    subcategory: 'Synth',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
//no use of gate, fixed length
SynthDef(\\moogbasstone2,{|out= 0 freq = 440 amp = 0.1 gate=1 attackTime= 0.2 fenvamount=0.5 cutoff= 1000 gain=2.0 pan=0.0|

	var osc, filter, env, filterenv;

	//alternative: richer source
	osc = Mix(Pulse.ar(freq.lag(0.05)*[1.0,1.001,2.0],Rand(0.45,0.5)!3,0.33));

	filterenv = EnvGen.ar(Env.adsr(attackTime,0.0,1.0,0.2),gate,doneAction:2);
	filter =  MoogFF.ar(osc,cutoff*(1.0+(fenvamount*filterenv)),gain);

	env = EnvGen.ar(Env.adsr(0.001,0.3,0.9,0.2),gate,doneAction:2);

	Out.ar(out,Pan2.ar((0.7*filter+(0.3*filter.distort))*env*amp,pan));

}).add;`,
  },
  {
    name: 'sm_bell',
    category: 'Bells',
    subcategory: 'Additive',
    credit: 'Julian Rohrhuber and Renate Wieser',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/research_and_tools/SeminaireMusical.scd
// Author: Julian Rohrhuber and Renate Wieser
// Licence: GPL-3.0
SynthDef("sm_bell", { arg freq=440, amp=0.5;
	n = 5;
	amp = AmpComp.kr(freq) * amp;
	Out.ar(0,
		Pan2.ar(
			Klang.ar(\`[
				[1] ++ ({ rrand(1.2, 5.8) } ! (n-1)),
				[1] ++ ({ rrand(0.1, 0.3) } ! (n-1)).sort.reverse,
				{ pi.rand } ! n
			], freq)
			* EnvGen.ar(Env.perc(0.03, Rand(0.3, 2), amp * 0.5), doneAction:2),
			Rand(-0.5, 0.5)
		)
	)

}).add;`,
  },
  {
    name: 'dxkWineBank',
    category: 'Bells',
    subcategory: 'Metallic',
    credit: 'Derek Kwan',
    tags: ['pitched', 'resonator'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkModal.scd
// Author: Derek Kwan
// Licence: GPL-3.0
//doesn't sound good at low freqs
SynthDef(\\dxkWineBank, {|t_trig = 1, freq = 1000, pitchy = 1,  amp = 1, pan = 0, out = 0|
	var freqs = freq * [1, 2.32, 4.25, 6.63, 9.38];
	var amps = [1, 0.6, 0.4, 0.2, 0.1] * freqs.size.reciprocal;
	var rings = [1, 0.8, 0.6, 0.4, 0.4]*pitchy;
	var exciter = Trig.ar(t_trig, 64/SampleRate.ir);
	var output = Klank.ar(\`[freqs, amps, rings], exciter);
	output = Pan2.ar(output, pan);
	DetectSilence.ar(output, doneAction: 2);
	Out.ar(out, output);
}).add;`,
  },
  {
    name: 'justwannahavefun',
    category: 'Bells',
    subcategory: 'Metallic',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'resonator'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
//added some modulation to ring frequency to roughen sound a bit
SynthDef(\\justwannahavefun,{|out= 0 freq = 440 amp = 0.1 ringTime=10.0 pan=(-0.1)|

	var impulse, filter, env;

  	impulse = Impulse.ar(0);

	filter = Ringz.ar(impulse,(freq.cpsmidi + (Rand(0.2,1.2)*SinOsc.kr(Rand(10,50)))).midicps,ringTime);

	env = EnvGen.ar(Env([0.0,1.0,1.0,0.0],[0.001,0.04,0.04]),doneAction:2);

	Out.ar(out,Pan2.ar((filter.softclip(0.9))*env*amp,pan));

}).add;`,
  },
  {
    name: 'pip',
    category: 'Bells',
    subcategory: 'Metallic',
    credit: 'Bjorn Westergard',
    tags: ['pitched'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/glass.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\pip, { | freq = 440, sustain = 1, amp = 1 |
Out.ar(0, XLine.ar(1,1/1000, sustain * 2, doneAction: 2) * Splay.ar(SinOsc.ar(freq * [0.99,2.001,1]) ,1) * 0.2 * amp);
}).add;`,
  },
  {
    name: 'bell_tubular',
    category: 'Bells',
    subcategory: 'Tubular',
    credit: 'nicolaariutti, edited by Ze Craum, via SynthDEFaults (Ze Craum)',
    tags: ['pitched', 'noise', 'resonator'],
    source: `// Source: https://sccode.org/1-5aD
// Author: nicolaariutti, edited by Ze Craum, via SynthDEFaults (Ze Craum)
// Licence: GPL-3.0
SynthDef(\\bell_tubular, {
	|freq = 440, t60=9, pitchy=1, amp=0.25, gate=1, pan = 0|
	var sig, exciter;
	exciter = WhiteNoise.ar() * EnvGen.ar(Env.perc(0.001, 0.05), gate) * 0.25;
	sig = DynKlank.ar(
		\`[
			[1, 2, 2.803, 3.871, 5.074, 7.81, 10.948, 14.421],   // freqs
			[1, 0.044, 0.891, 0.0891, 0.794, 0.1, 0.281, 0.079], // amplitudes
			[1, 0.205, 1, 0.196, 0.339, 0.047, 0.058, 0.047]*t60     // ring times
		],
		exciter,
		freqscale: freq);
	DetectSilence.ar(sig, 0.001, 0.5, doneAction:2);
	Out.ar(0, Pan2.ar(sig, pan, amp));
//This is the same used for glockenspiel, xylophone, marimba and regular bell, what changes is only the ring time t60
//By nicolaariutti and edited by Zé Craum
//	http://sccode.org/1-5ay#c835
}).add;`,
  },
  {
    name: 'clap',
    category: 'Drums',
    subcategory: 'Clap',
    credit: 'otophilia (08091500Acid309)',
    tags: ['percussive', 'noise'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/pieces/acid_otophilia.scd
// Author: otophilia (08091500Acid309)
// Licence: GPL-3.0
SynthDef("clap", {
		arg outBus=0, amp = 0.5;
		var env1, env2, out, noise1, noise2;

		env1 = EnvGen.ar(Env.new([0, 1, 0, 1, 0, 1, 0, 1, 0], [0.001, 0.013, 0, 0.01, 0, 0.01, 0, 0.03], [0, -3, 0, -3, 0, -3, 0, -4]));
		env2 = EnvGen.ar(Env.new([0, 1, 0], [0.02, 0.3], [0, -4]), doneAction:2);

		noise1 = WhiteNoise.ar(env1);
		noise1 = HPF.ar(noise1, 600);
		noise1 = BPF.ar(noise1, 2000, 3);

		noise2 = WhiteNoise.ar(env2);
		noise2 = HPF.ar(noise2, 1000);
		noise2 = BPF.ar(noise2, 1200, 0.7, 0.7);

		out = noise1 + noise2;
		out = out * 2;
		out = out.softclip * amp;

		Out.ar(outBus, out.dup);
	}).add;`,
  },
  {
    name: 'dxkClap1',
    category: 'Drums',
    subcategory: 'Clap',
    credit: 'Derek Kwan',
    tags: ['percussive', 'noise'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
// abstracted out from 08091500Acid309 by_otophilia
SynthDef(\\dxkClap1, {	|t_trig = 1, rel = 0.3, hip1 = 600, bp1 = 2000, brq1 = 3, hip2 = 1000, bp2 = 1200, brq2 = 0.7, ampn2 = 0.7, out = 0, pan = 0, amp = 1|
		var env1, env2, output, noise1, noise2;
		var env1lvl, env1time, env1curve;
		var env2lvl, env2time, env2curve;

		env1lvl = [0, 1, 0, 1, 0, 1, 0, 1, 0];
		env1time = [0.001, 0.013, 0, 0.01, 0, 0.01, 0, 0.03];
		env1curve = [0, -3, 0, -3, 0, -3, 0, -4];
		env2lvl = [0,1,0];
		env2time = [0.02, rel];
		env2curve = [0, -4];

	    env1 = EnvGen.ar(Env.new(env1lvl, env1time, env1curve), t_trig); //attack
     	env2 = EnvGen.ar(Env.new(env2lvl, env2time, env2curve), t_trig, doneAction:2); //release

		noise1 = WhiteNoise.ar(env1);
		noise1 = HPF.ar(noise1, hip1);
		noise1 = BPF.ar(noise1, bp1, brq1);

		noise2 = WhiteNoise.ar(env2);
		noise2 = HPF.ar(noise2, hip2);
		noise2 = BPF.ar(noise2, bp2, brq2, ampn2);

		output = noise1 + noise2;
		output = output.softclip * amp;
		output = Pan2.ar(output, pan);

		Out.ar(out, output);
}).add;`,
  },
  {
    name: 'handclapsmash',
    category: 'Drums',
    subcategory: 'Clap',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['percussive', 'noise'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\handclapsmash,{|out= 0 amp = 0.1 gate=1 cutoff= 12000 rq=0.5 releaseTime=0.5 pan=0.0|

	var noise, filter, filterenv, env;

	noise = WhiteNoise.ar;

	filterenv = EnvGen.ar(Env([0.0,1.0,0.3,0.0],[0.0,0.3,0.3]));
	//this involves a gate control, less use here
	//filterenv = EnvGen.ar(Env.adsr(0.0,0.3,0.3,0.3),gate);

	filter = BHiPass.ar(RLPF.ar(noise,cutoff*filterenv,rq),150);

	//body
	filter = BPeakEQ.ar(filter,440,1.0,8);
	//snap
	filter = BPeakEQ.ar(filter,1200,1.0,14);

	//no gate, fixed percussion sound
	env = EnvGen.ar(Env.perc(0.005,releaseTime),doneAction:2);

	Out.ar(out,Pan2.ar(filter*env*amp,pan));

}).add;`,
  },
  {
    name: 'handclapsmash2',
    category: 'Drums',
    subcategory: 'Clap',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['percussive', 'noise', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
//with dirty attack
SynthDef(\\handclapsmash2,{|out= 0 amp = 0.1 gate=1 cutoff= 12000 cutoff2=10000 rq=0.5 modamount=0.0 modrate=50 releaseTime=0.7 pan=0.0|

	var noise, filter, filterenv, modulation, env;

	noise = WhiteNoise.ar;

	filterenv = EnvGen.ar(Env([0.0,1.0,0.3,0.0],[0.0,0.3,0.3]));

	modulation = (LFSaw.ar(modrate).range(0.0,1.0))*EnvGen.ar(Env([1,1,0,0],[0.1,0.0,1.0]));

	//filter = BHiPass.ar(RLPF.ar(noise,cutoff*filterenv*(1.0+(modamount*modulation)),rq),150); //alternative
	filter = BHiPass.ar(RLPF.ar(noise,cutoff*filterenv+ (cutoff2*modamount*modulation),rq),150);

	//body
	filter = BPeakEQ.ar(filter,440,1.0,8);
	//snap
	filter = BPeakEQ.ar(filter,1200,1.0,14);

	//no gate, fixed percussion sound
	env = EnvGen.ar(Env.perc(0.005,releaseTime),doneAction:2);

	//amp modulation too not very effective ((1.0-modamount)+(modamount*modulation))
	Out.ar(out,Pan2.ar(filter*env*amp,pan));

}).add;`,
  },
  {
    name: 'dxkCymb808',
    category: 'Drums',
    subcategory: 'Cymbal',
    credit: 'Derek Kwan',
    tags: ['percussive'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
//adapted from the ryan brown synthdef \\cymbal808_ryan from the supercollider-quarks
//synthdefpool
SynthDef(\\dxkCymb808, {|t_trig = 1, basefreq = 205.35, len = 0.25, sustain = 0.5, att = 0.001, out = 0, pan = 0, amp = 1|
	var freqArray, sig1, sig2,env, sig1env, output, failsafe;
	freqArray = basefreq * [ 1, 1.4823959094229, 1.800048697346, 2.545458972486, 2.6322863403944, 3.9552471390309 ];
	sig2 = Pulse.ar(freqArray, 0.55, 0.9);
	sig2 = Mix.ar(sig2);
	sig1 = Pulse.ar(freqArray, 0.5);
	sig1 = Mix.ar(sig1);
	sig1 = ( BinaryOpUGen('==', sig1, 6) * 0.6) + ( BinaryOpUGen('==', sig1, 2)*0.2)+( BinaryOpUGen('==', sig1, 1)*0.9);
	sig1env = EnvGen.ar(Env([1.0, 1.0, 0.6], [att, len], -4), t_trig);
	env = EnvGen.ar(Env([1.0, 0.4, 0], [att, len, 0.05], -4), t_trig);
	output = sig1 + sig2;
	output = SOS.ar(output, 0.175812, 0.351623, 0.175812, 0.834059, -0.537305);
	output = SOS.ar(output, 0.669886, -1.33977, 0.669886, 0.968752, -0.710791);
	output = SOS.ar(output, 0.669886, -1.33977, 0.669886, 0.968752, -0.710791 );
	output = output * env;
	output = DelayN.ar(output, 0.005, 0.005);
	output = FreeVerb.ar(output, sustain);
	failsafe = FreeSelf.kr(Trig.kr(t_trig) * (amp <= 0));
	DetectSilence.ar(output, time: 0.01, doneAction:2);
	output = Pan2.ar(output*amp, pan);
	Out.ar(out, output);
}).add;`,
  },
  {
    name: 'dxkCymb808_2',
    category: 'Drums',
    subcategory: 'Cymbal',
    credit: 'Derek Kwan',
    tags: ['percussive', 'subtractive'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkCymb808_2, {|t_trig = 1, out=0, basefreq = 300, len = 0.25, amp=1, pan = 0|


	var freqs = basefreq * [ 1, 1.4823959094229, 1.800048697346, 2.545458972486, 2.6322863403944, 3.9552471390309 ];
	var signal, pulseEnv;

	pulseEnv = EnvGen.ar(Env([1.0, 0.6], [len], [-0.5]), t_trig);
	signal = Mix.new(LFPulse.ar(freqs * 4.09));
	signal = (BinaryOpUGen('==', signal, 6.0) * 0.6) + (BinaryOpUGen('==', signal, 2.0) * 0.2) + (BinaryOpUGen('==', signal, 1.0) * 0.9); // XOR
 	signal = (signal * pulseEnv) + (Mix.new(LFPulse.ar(freqs, width:0.55)) * 0.9);
	signal = RLPF.ar(signal, 7000, 0.6);
 	signal = RHPF.ar(signal, 6800, 1.5);
	signal = RHPF.ar(signal, 6800, 1.5);
	signal = RHPF.ar(signal, 1200, 1.5);
	signal = signal + FreeVerb.ar(signal);
	signal = signal * EnvGen.ar(Env([0, 1, 0.4, 0, 0], [0.002, len, 0.05, 0.5], [0, -0.5, 0, -50]), t_trig, doneAction:2);
	signal = [signal, DelayN.ar(signal, 0.005, 0.005)];
	signal = Pan2.ar(signal, pan, amp * 0.4);
	Out.ar(out, signal);
}).add;`,
  },
  {
    name: 'dxkHh1',
    category: 'Drums',
    subcategory: 'Hat',
    credit: 'Derek Kwan',
    tags: ['percussive', 'subtractive'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
//adapted from joe sullivan's synthesizing hihats http://joesul.li/van/synthesizing-hi-hats/
SynthDef(\\dxkHh1, {|t_trig = 1, basefreq = 40,  att = 0.001, len = 0.1, rq = 0.1, hpfreq = 7000, lopfreq = 10000, out = 0, pan = 0, amp = 1|
	var freqarr, output, env;
	freqarr = basefreq * [2,3,4.16, 5.43, 6.79,8.21];
	output = Mix.ar(Pulse.ar(freqarr, mul:1/freqarr.size));
	output = BPF.ar(output, 10000, rq);
	output = RHPF.ar(output, 7000, rq);
	env = EnvGen.ar(Env.perc(att, len, amp), t_trig, doneAction: 2);
	output = output *env;
	output = Pan2.ar(output, pan);
	Out.ar(out, output * (amp * 3));
}).add;`,
  },
  {
    name: 'dxkHh2',
    category: 'Drums',
    subcategory: 'Hat',
    credit: 'Derek Kwan',
    tags: ['percussive', 'noise'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkHh2, {|t_trig = 1, len = 0.125, att = 0.001, rq = 0.35, lp = 10000, bplow = 5000, bphigh = 8000, amp = 1, pan = 0, out = 0|
	var bpenv, main, env,glide;
	env = EnvGen.ar(Env.perc(att, len, 1 -8), doneAction:2);
	glide = (bphigh-bplow).abs;
	main = WhiteNoise.ar() *env;
	bpenv = EnvGen.ar(Env.perc(att, len, glide, -8));
	bpenv = (glide-bpenv)+bplow.min(bphigh);
	main = BPF.ar(main, bpenv, rq);
	main = LPF.ar(main, lp);
	main = main * amp;
	main = Pan2.ar(main, pan);
	Out.ar(out, main);
}).add;`,
  },
  {
    name: 'dxkHh3',
    category: 'Drums',
    subcategory: 'Hat',
    credit: 'Derek Kwan',
    tags: ['percussive', 'noise', 'resonator'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
// abstracted out from 08091500Acid309 by_otophilia
SynthDef(\\dxkHh3, {|t_trig =1, rel = 0.2, hip1 = 1000, bp2 = 6000, brq1 = 2, brq2 = 0.9, bls2 = 3000, brs2 = 0.5, hip2 = 1000, hrq2 = 1.5, out = 0, amp = 1, pan = 0|
		var env1, env2, output, oscs1, noise, n = 5, n2 = 8;

		thisThread.randSeed = 4;

		env1 = EnvGen.ar(Env.new([0, 1.0, 0], [0.001, rel], [0, -12]), t_trig, doneAction: 2);
		env2 = EnvGen.ar(Env.new([0, 1.0, 0.05, 0], [0.002, 0.25*rel, 0.15*rel], [0, -4, -4]), t_trig, doneAction:0);

	    //tone
		oscs1 = Mix.fill(n, {|i|
			SinOsc.ar(
				( i.linlin(0, n-1, 42, 74) + rand2(4.0) ).midicps,
				SinOsc.ar( (i.linlin(0, n-1, 78, 80) + rand2(4.0) ).midicps, 0.0, 12),
				1/n
			)
		});

	    oscs1 = BHiPass.ar(oscs1, hip1, brq1, env1);

	    //noise
		noise = WhiteNoise.ar;
		noise = Mix.fill(n2, {|i|
			var freq;
			freq = (i.linlin(0, n-1, 40, 50) + rand2(4.0) ).midicps.reciprocal;
			CombN.ar(noise, 0.04, freq, 0.1)
		}) * (1/n) + noise;
		noise = BPF.ar(noise, bp2, brq2, 0.5, noise);
		noise = BLowShelf.ar(noise, bls2, brs2, -6);
		noise = BHiPass.ar(noise, hip2, hrq2, env2);

		output = noise + oscs1;
		output = output.softclip;
		output = output * amp;
		output = Pan2.ar(output, pan);
		Out.ar(out, output);
	}).add;`,
  },
  {
    name: 'hihat',
    category: 'Drums',
    subcategory: 'Hat',
    credit: 'Nathan Ho (Snappizz), via SynthDEFaults (Ze Craum)',
    tags: ['percussive', 'noise'],
    source: `// Source: https://sccode.org/1-5aD
// Author: Nathan Ho (Snappizz), via SynthDEFaults (Ze Craum)
// Licence: GPL-3.0
SynthDef("hihat", {arg out = 0, amp = 0.5, att = 0.01, rel = 0.2, ffreq = 6000, pan = 0;
	var env, snd;
	env = Env.perc(att, rel, amp).kr(doneAction: 2);
	snd = WhiteNoise.ar;
	snd = HPF.ar(in: snd, freq: ffreq, mul: env);
	Out.ar(out, Pan2.ar(snd, pan));

//By Nathan Ho aka Snappizz
//http://sccode.org/1-523
}).add;`,
  },
  {
    name: 'dxkBd1',
    category: 'Drums',
    subcategory: 'Kick',
    credit: 'Derek Kwan',
    tags: ['percussive', 'noise'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkBd1, {|t_trig = 1, basefreq = 45, overdrive = 2, len=0.5, att = 0.002, fgprop =0.3, fgdprop = 0.9, noisiness=0.2, lop = 1250, amp = 1, pan = 0, out = 0|

	//fgprop = frequency glide in proportion to freq
	//fgdprop = freq glide duration in proportion to dur
	//freq = fundamental
	var freqenv, noise, main, fgdur, fgact, env;
	fgdur = Clip.ir(len * fgdprop, 0, len); //real value of fgdprop
	fgact = fgprop*basefreq; //actual hz to glide over
	freqenv = EnvGen.ar(Env.perc(att, fgdur, fgact, -4),t_trig);
	freqenv = (freqenv + basefreq) + PinkNoise.ar(noisiness);
	main = SinOsc.ar(freqenv);
	main = LPF.ar(main, lop);
	env = EnvGen.ar(Env.perc(att, len, amp, -4), t_trig, doneAction: 2);
	main = main * env;
	main = (main * overdrive).tanh;
	main = Pan2.ar(main, pan);
	Out.ar(out, main);
}).add;`,
  },
  {
    name: 'dxkBd2',
    category: 'Drums',
    subcategory: 'Kick',
    credit: 'Derek Kwan',
    tags: ['percussive'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkBd2, {|t_trig = 1, basefreq = 55, rq = 0.1, overdrive = 2, samplen = 100, amp = 1, pan = 0, out = 0|
	var output, failsafe, makeupgain = 3.5;
	output = Trig.ar(t_trig,samplen/SampleRate.ir);
	output = BPF.ar(output,basefreq,rq,amp*makeupgain);
	output = (output * overdrive).tanh;
	failsafe = FreeSelf.kr(Trig.kr(t_trig) * (amp <= 0));
	DetectSilence.ar(output, time: 0.1, doneAction:2);
	output = Pan2.ar(output*amp, pan);
	Out.ar(out, output);
}).add;`,
  },
  {
    name: 'dxkBd3',
    category: 'Drums',
    subcategory: 'Kick',
    credit: 'Derek Kwan',
    tags: ['percussive', 'noise', 'subtractive'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkBd3, {	|freq = 43, att = 0.005, ampnoise = 1, rel = 0.32, out = 0, pan = 0, amp = 1|
		var env0, env1, env1m, output;

		env0 =  EnvGen.ar(Env.new([0.5, 1, 0.5, 0], [att, 0.1875*rel, 0.8125*rel], [-4, -2, -4]), doneAction:2);
		env1 = EnvGen.ar(Env.new([2.52*freq, 1.35155167*freq, freq], [att, 0.90625*rel], [-4, -5]));


		output = LFPulse.ar(env1, 0, 0.5, 1, -0.5);
		output = output + WhiteNoise.ar(ampnoise);
		output = LPF.ar(output, env1*1.5, env0);
		output = output + SinOsc.ar(env1, 0.5, env0);

		output = output * 1.2;
		output = output.clip2(1)*amp;
	    output = Pan2.ar(output, pan);
		Out.ar(out, output);
}).add;`,
  },
  {
    name: 'eightoeightkick',
    category: 'Drums',
    subcategory: 'Kick',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['percussive', 'resonator'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\eightoeightkick,{|out= 0 freq = 440 amp = 0.1 ringTime=10.0 releaseTime=1.0 distortion = 0.1 pan=(-0.1)|

	var impulse, filter, env;

  	impulse = Impulse.ar(0);

	filter = Ringz.ar(impulse,XLine.ar(freq,60,0.1),ringTime);

	env = EnvGen.ar(Env.perc(0.001,releaseTime),doneAction:2);

	filter = (1.0-distortion)*filter + (distortion*(filter.distort));
	Out.ar(out,Pan2.ar(filter*env*amp,pan));

}).add;`,
  },
  {
    name: 'kick',
    category: 'Drums',
    subcategory: 'Kick',
    credit: 'Nathan Ho (Snappizz), via SynthDEFaults (Ze Craum)',
    tags: ['percussive'],
    source: `// Source: https://sccode.org/1-5aD
// Author: Nathan Ho (Snappizz), via SynthDEFaults (Ze Craum)
// Licence: GPL-3.0
SynthDef("kick", {arg out = 0, amp = 0.3, sinfreq = 60, glissf = 0.9, att = 0.01, rel = 0.45, pan = 0;
	var env, snd, ramp;
	env = Env.perc(att, rel, amp).kr(doneAction: 2);
	ramp = XLine.kr(
		start: sinfreq,
		end: sinfreq * glissf,
		dur: rel
	);
	snd = SinOsc.ar(freq: ramp, mul: env);
	snd = Pan2.ar(snd, pan);
	Out.ar(out, snd);

//By Nathan Ho aka Snappizz
//http://sccode.org/1-523
}).add;`,
  },
  {
    name: 'kick3',
    category: 'Drums',
    subcategory: 'Kick',
    credit: 'kenbrant1',
    tags: ['percussive'],
    source: `// Source: https://github.com/kenbrant1/SynthDefs-for-Patterns/blob/master/all.scd
// Author: kenbrant1
// Licence: GPL-3.0
SynthDef("kick3", {arg punch = 1, amp = 1;
    var freq = EnvGen.kr(Env([400, 66], [0.08], -3)),
	sig = Normalizer.ar(SinOsc.ar(freq, 0.5pi, punch).distort, 1) * amp
            * EnvGen.kr(Env([0, 1, 0.8, 0], [0.01, 0.1, 0.2]), doneAction: 2);
    Out.ar(0, sig ! 2);
}).add;`,
  },
  {
    name: 'kik',
    category: 'Drums',
    subcategory: 'Kick',
    credit: 'Bjorn Westergard',
    tags: ['percussive', 'subtractive'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/glitch_funk.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\kik, { |preamp = 1, amp = 1, curve, kiklen|
    var freq = EnvGen.kr(Env([150, 50, 35, 25], [0.001, 0.2, 0.4], curve),
timeScale: kiklen, doneAction: 2),
        sig =
                        RLPF.ar(
                        LFTri.ar(freq, 0.5pi * LFSaw.ar(Line.kr(150, 30, 0.05), 0.75pi),
preamp).ring1(100).distort.clip2.tanh * amp
            * EnvGen.kr(Env([0, 1, 0.5, 0], [0.001, 0.2, 0.4]), timeScale:
kiklen),
                        Line.kr(300, 25, 0.05), Line.kr(0.01, 0.5, 0.05));
    Out.ar(0, sig ! 2);
}).add;`,
  },
  {
    name: 'click',
    category: 'Drums',
    subcategory: 'Noise',
    credit: 'Bjorn Westergard',
    tags: ['percussive', 'noise'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/funk_drum.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\click, {| out = 0, amp = 0, dur = 1 |
Out.ar(out, XLine.ar(1,1/1000,dur*2, doneAction:2) * BPF.ar(PinkNoise.ar,XLine.ar(20000,LinLin.kr(amp,0,1,200,1000),dur),XLine.ar(0.99,0.01,dur)).dup * 0.8 * amp);
}).add;`,
  },
  {
    name: 'dxkSd1',
    category: 'Drums',
    subcategory: 'Snare',
    credit: 'Derek Kwan',
    tags: ['percussive', 'noise'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSd1, {|t_trig = 1, basefreq = 300, len = 0.125, fgprop = 0.5, fgdprop = 0.75, rq = 0.1, lop = 5000, att = 0.002, amp = 1, pan = 0, out = 0|
	//penv = pitch envelope
	//fgprop = frequency glide in proportion to freq
	//fgdprop = freq glide duration in proportion to dur
	//freqbase = fundamental
	var output, ampenv, penv, gaincomp = 9;
	output = WhiteNoise.ar()*gaincomp;
	penv = EnvGen.ar(Env.perc(att, len*fgdprop, basefreq*fgprop), t_trig);
	penv = penv + basefreq;
	output = BPF.ar(output,penv, rq);
	output = LPF.ar(output, lop, amp);
	ampenv = EnvGen.ar(Env.perc(att, len), t_trig, doneAction: 2);
	output = output * ampenv;
	output = Pan2.ar(output, pan);
	Out.ar(out, output);
}).add;`,
  },
  {
    name: 'dxkSd2',
    category: 'Drums',
    subcategory: 'Snare',
    credit: 'Derek Kwan',
    tags: ['percussive', 'noise'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
//adapted+modified from snare1.pd pure data patch by user ichabod of pdpatchrepo
SynthDef(\\dxkSd2, {|t_trig = 1, basefreq = 180, freq1amp = 0.75, freq2amp = 1, lopfreq = 1000, hipfreq = 950, lopamp = 0.5, hipamp = 1, att = 0.001, len = 0.1, amp = 1, pan = 0, out = 0|
	var oscs, oenv1, oenv2, noise, lonoise, loenv, hinoise, hienv, output;
	oscs = SinOsc.ar([basefreq, basefreq*1.83], 0, [0.75, 1]);
	oenv1 = EnvGen.ar(Env.perc(att, len*0.53), t_trig);
	oenv2 = EnvGen.ar(Env.perc(att, len), t_trig, doneAction: 2);
	oscs = Mix.new(oscs * [oenv1, oenv2]);
	noise = WhiteNoise.ar();
	lonoise = LPF.ar(noise, lopfreq);
	loenv = EnvGen.ar(Env.perc(att, len*0.6, lopamp), t_trig);
	lonoise = lonoise * loenv;
	hinoise = HPF.ar(noise, hipfreq);
	hienv = EnvGen.ar(Env.perc(att, len*0.46,hipamp), t_trig);
	hinoise = hinoise*hienv;
	output = oscs + lonoise + hinoise;
	output = Pan2.ar(output, pan)*amp;
	Out.ar(out, output);
}).add;`,
  },
  {
    name: 'dxkSd3',
    category: 'Drums',
    subcategory: 'Snare',
    credit: 'Derek Kwan',
    tags: ['percussive', 'noise'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
//adapted+modified from snare2.pd pure data patch by user ichabod of pdpatchrepo
SynthDef(\\dxkSd3, {|t_trig = 1, basefreq = 150, att = 0.001, len = 0.3, lopfreq = 1200, rq = 0.3, tone = 0.7, snare = 0.5, amp = 1, pan = 0, out = 0|
	var freqs, rqs, bpmuls, fenv, drumhead, snares, noise, nmul, lonoise, hinoise, output, nenv, rand,  lofreq, hifreq, loenv, hienv, lomul;

	//random number
	rand = TIRand.kr(0,101, t_trig);
	
	freqs = basefreq * [1, 2.03, 3.26, 4.6];
	rqs = rq * [1/2, 1, 1/2, 1/2];
	bpmuls = 3 * [8.333, 10, 5, 1];
	fenv = EnvGen.ar(Env.perc(att, len), t_trig, doneAction: 2);
	noise = WhiteNoise.ar(1.4)+1.4;
	noise = Select.ar(noise, [DC.ar(-1), DC.ar(0), DC.ar(1)]);
	nmul = rand/800.0 + 0.875;
	nenv = EnvGen.ar(Env.perc(att, len*0.46, nmul), t_trig);
	noise = noise * nenv;
	
	//drum head formants
	drumhead = Resonz.ar(LPF.ar(noise, lopfreq), freqs, rqs, bpmuls);
	drumhead = drumhead * tone;

	//snares
	lofreq = rand + 900;
	hifreq = lofreq* 0.95;
	lonoise = LPF.ar(noise, lofreq);
	lomul = (rand/500.0) + 0.4;
	loenv = EnvGen.ar(Env.perc(att, len*0.66,lomul), t_trig);
	lonoise = lonoise * loenv;
	hinoise = HPF.ar(noise, hifreq);
	hienv = EnvGen.ar(Env.perc(att, len*0.466), t_trig);
	hinoise = hinoise * hienv;
	snares = lonoise + hinoise;
	snares = snares * snare;
	output = drumhead + snares;
	output = Pan2.ar(output, pan);
	Out.ar(out, output);
}).add;`,
  },
  {
    name: 'dxkSd4',
    category: 'Drums',
    subcategory: 'Snare',
    credit: 'Derek Kwan',
    tags: ['percussive', 'noise', 'subtractive'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
// abstracted out from 08091500Acid309 by_otophilia
SynthDef(\\dxkSd4, {	|t_trig = 1, freq = 60, fglide = 1.83, fdip - 0.82, rel = 0.13, hipsn = 200, snrq1 = 2, bpsn = 6900, snrq2 = 0.6, amptone = 1, ampsnares = 0.2, out = 0, amp = 1, pan = 0|
		var env0, env1, env2, env1m, oscs, noise, output;

		env0 = EnvGen.ar(Env.new([0.5, 1, 0.5, 0], [0.005, rel*0.23, rel*0.77], [-4, -2, -4]), t_trig, amptone);
		env1 = EnvGen.ar(Env.new([freq*fglide, freq, freq*fdip], [0.005, rel*0.77], [-4, -5]), t_trig);
		env1m = env1.midicps;
		env2 = EnvGen.ar(Env.new([1, 0.4, 0], [0.05, rel], [-2, -2]), t_trig, doneAction:2);

		oscs = LFPulse.ar(env1m, 0, 0.5, 1, -0.5) + LFPulse.ar(env1m * 1.6, 0, 0.5, 0.5, -0.25);
		oscs = LPF.ar(oscs, env1m*1.2, env0);
		oscs = oscs + SinOsc.ar(env1m, 0.8, env0);

		noise = WhiteNoise.ar(0.2);
		noise = HPF.ar(noise, hipsn, snrq1);
		noise = BPF.ar(noise, bpsn, snrq2, 3) + noise;
		noise = noise * env2;

		output = oscs + noise;
	    output = output.clip2(1) * amp;
	    output = Pan2.ar(output, pan);

		Out.ar(out, output);
}).add;`,
  },
  {
    name: 'kraftySnr',
    category: 'Drums',
    subcategory: 'Snare',
    credit: 'Bjorn Westergard',
    tags: ['percussive', 'noise'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/polar.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\kraftySnr, { |amp = 1, freq = 2000, rq = 3, decay = 0.3, pan, out|

var sig = PinkNoise.ar(amp),

env = EnvGen.kr(Env.perc(0.01, decay), doneAction: 2);

sig = BPF.ar(sig, freq, rq, env);

Out.ar(out, Pan2.ar(sig, pan))

}).add;`,
  },
  {
    name: 'snare',
    category: 'Drums',
    subcategory: 'Snare',
    credit: 'otophilia (08091500Acid309)',
    tags: ['percussive', 'noise', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/pieces/acid_otophilia.scd
// Author: otophilia (08091500Acid309)
// Licence: GPL-3.0
SynthDef("snare", {
		arg outBus=0, amp=0.8;
		var env0, env1, env2, env1m, oscs, noise, out;

		env0 = EnvGen.ar(Env.new([0.5, 1, 0.5, 0], [0.005, 0.03, 0.10], [-4, -2, -4]));
		env1 = EnvGen.ar(Env.new([110, 60, 49], [0.005, 0.1], [-4, -5]));
		env1m = env1.midicps;
		env2 = EnvGen.ar(Env.new([1, 0.4, 0], [0.05, 0.13], [-2, -2]), doneAction:2);

		oscs = LFPulse.ar(env1m, 0, 0.5, 1, -0.5) + LFPulse.ar(env1m * 1.6, 0, 0.5, 0.5, -0.25);
		oscs = LPF.ar(oscs, env1m*1.2, env0);
		oscs = oscs + SinOsc.ar(env1m, 0.8, env0);

		noise = WhiteNoise.ar(0.2);
		noise = HPF.ar(noise, 200, 2);
		noise = BPF.ar(noise, 6900, 0.6, 3) + noise;
		noise = noise * env2;

		out = oscs + noise;
		out = out.clip2(1) * amp;

		Out.ar(outBus, out.dup);
	}).add;`,
  },
  {
    name: 'sinepluck',
    category: 'Guitar',
    subcategory: 'Plucked',
    credit: 'Bjorn Westergard',
    tags: ['pitched'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/bjorklund.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef("sinepluck", {
arg freq = 440, amp = 1, dur;
var mod,tone;
amp = amp * 0.8;
dur =1/6;
mod = VarSaw.ar(freq*2, mul: XLine.ar(0.2,0.8,dur/2), width: XLine.ar(1,1/1000,dur*64));
tone = SinOsc.ar(freq, mod).dup * 0.1 * XLine.ar(1,1/1000,dur*4, doneAction:2) * XLine.ar(1/1000,1,0.001) * amp;
tone = [DelayC.ar(tone , 1, LFNoise2.ar(1/2).range(0,0.012)), DelayC.ar(tone , 1, LFNoise2.ar(1/2).range(0.012,0))];
tone = tone * XLine.ar(1/10000,1,0.005);
Out.ar(0,tone);
}).add;`,
  },
  {
    name: 'sm_string',
    category: 'Guitar',
    subcategory: 'Plucked',
    credit: 'Julian Rohrhuber and Renate Wieser',
    tags: ['pitched', 'resonator'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/research_and_tools/SeminaireMusical.scd
// Author: Julian Rohrhuber and Renate Wieser
// Licence: GPL-3.0
SynthDef("sm_string", { arg freq=440, amp=0.5;
	var u, exc, sustain, detuneStrings, attackPeriod;
	amp = AmpComp.kr(freq) * amp * 2;
	attackPeriod = freq.linlin(440, 15000, 0.006, 0.00001);
	exc = LFDNoise3.ar(min(freq*6, 20000), Decay2.ar(Impulse.ar(0, 0, 0.5), attackPeriod, attackPeriod * 3));
	sustain = ExpRand(1.3, 2.1);
	detuneStrings = [0, Rand(-0.1, 0.1)];
	u = LPF.ar(
		CombC.ar(exc, 0.04, (freq + detuneStrings).reciprocal, sustain).sum,
		min(20000, freq * Rand(1.3, 3))
	);

	//DetectSilence.ar(u, doneAction:2);
	amp = amp * EnvGen.ar(Env.linen(0, sustain, 0.1), doneAction:2);
	Out.ar(0,
		Pan2.ar(u * amp, freq.cpsmidi % 12 / 6 - 1)
	);
}).add;`,
  },
  {
    name: 'dxkRhodes1',
    category: 'Keys',
    subcategory: 'Electric Piano',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkPitched.scd
// Author: Derek Kwan
// Licence: GPL-3.0
//from FM Rhodes by snappizz found on sccode (synthdef as rhodey_sc)
//very minor tweaks (arg-izing matt, decay, rel)
SynthDef(\\dxkRhodes1, {
    |
    // standard meanings
    out = 0, freq = 440, gate = 1, pan = 0, amp = 0.1,
    // all of these range from 0 to 1
    vel = 0.8, modIndex = 0.2, mix = 0.2, lfoSpeed = 0.4, lfoDepth = 0.1,
	att = 0.001, decay = 1.5, rel = 0.1
    |
    var env1, env2, env3, env4;
    var osc1, osc2, osc3, osc4, snd;

    lfoSpeed = lfoSpeed * 12;

    env1 = EnvGen.ar(Env.adsr(att, 0.833*decay, 0.0, 0.04, curve: \\lin),gate);
    env2 = EnvGen.ar(Env.adsr(att, 0.667*decay, 0.0, 0.04, curve: \\lin),gate);
    env3 = EnvGen.ar(Env.adsr(att, decay, 0.0, 0.04, curve: \\lin),gate);
    env4 = EnvGen.ar(Env.adsr(att, decay, 0.0, 0.04, curve: \\lin),gate);

    osc4 = SinOsc.ar(freq) * 2pi * 2 * 0.535887 * modIndex * env4 * vel;
    osc3 = SinOsc.ar(freq * 2, osc4) * env3 * vel;
    osc2 = SinOsc.ar(freq * 30) * 2pi * 0.108819 * env2 * vel;
    osc1 = SinOsc.ar(freq * 2, osc2) * env1 * vel;
    snd = Mix((osc3 * (1 - mix)) + (osc1 * mix));
    snd = snd * (SinOsc.ar(lfoSpeed) * lfoDepth + 1);

    // using the doneAction: 2 on the other envs can create clicks (bc of the linear curve maybe?)
    snd = snd * EnvGen.ar(Env.asr(att, 1, rel), gate, doneAction: 2);
    snd = Pan2.ar(snd, pan, amp);

    Out.ar(out, snd);
}).add;`,
  },
  {
    name: 'Piano_rhodeySC',
    category: 'Keys',
    subcategory: 'Electric Piano',
    credit: 'Nathan Ho (Snappizz), via SynthDEFaults (Ze Craum)',
    tags: ['pitched'],
    source: `// Source: https://sccode.org/1-5aD
// Author: Nathan Ho (Snappizz), via SynthDEFaults (Ze Craum)
// Licence: GPL-3.0
SynthDef(\\Piano_rhodeySC, {
	//FM Rhodes Synthethizer
    |
    // standard meanings
    out = 0, freq = 440, gate = 1, pan = 0, amp = 0.1,
    // all of these range from 0 to 1
    vel = 0.8, modIndex = 0.2, mix = 0.2, lfoSpeed = 0.4, lfoDepth = 0.1
    |
    var env1, env2, env3, env4;
    var osc1, osc2, osc3, osc4, snd;

    lfoSpeed = lfoSpeed * 12;

    freq = freq * 2;

    env1 = EnvGen.ar(Env.adsr(0.001, 1.25, 0.0, 0.04, curve: \\lin));
    env2 = EnvGen.ar(Env.adsr(0.001, 1.00, 0.0, 0.04, curve: \\lin));
    env3 = EnvGen.ar(Env.adsr(0.001, 1.50, 0.0, 0.04, curve: \\lin));
    env4 = EnvGen.ar(Env.adsr(0.001, 1.50, 0.0, 0.04, curve: \\lin));

    osc4 = SinOsc.ar(freq * 0.5) * 2pi * 2 * 0.535887 * modIndex * env4 * vel;
    osc3 = SinOsc.ar(freq, osc4) * env3 * vel;
    osc2 = SinOsc.ar(freq * 15) * 2pi * 0.108819 * env2 * vel;
    osc1 = SinOsc.ar(freq, osc2) * env1 * vel;
    snd = Mix((osc3 * (1 - mix)) + (osc1 * mix));
    snd = snd * (SinOsc.ar(lfoSpeed) * lfoDepth + 1);

    // using the doneAction: 2 on the other envs can create clicks (bc of the linear curve maybe?)
    snd = snd * EnvGen.ar(Env.asr(0, 1, 0.1), gate, doneAction: 2);
    snd = Pan2.ar(snd, pan, amp);

    Out.ar(out, snd);
//By Nathan Ho aka Snappizz
//http://sccode.org/1-522
}).add;`,
  },
  {
    name: 'harpsichord_pluck',
    category: 'Keys',
    subcategory: 'Harpsichord',
    credit: 'Ze Craum, via SynthDEFaults (Ze Craum)',
    tags: ['pitched', 'noise', 'resonator'],
    source: `// Source: https://sccode.org/1-5aD
// Author: Ze Craum, via SynthDEFaults (Ze Craum)
// Licence: GPL-3.0
SynthDef(\\harpsichord_pluck, {
	|amp=0.1, freq=440, pan=0, atk=0, rel=0, trig= 1, maxdelaytime= 0.2, decaytime= 7, coef= 0.1|
	var env, sig, delay;
	env = EnvGen.kr(Env.linen(atk, decaytime, rel), doneAction: Done.freeSelf);
	sig = PinkNoise.ar(amp); //Can use white noise here, but Pink is more realistic
	delay = freq.reciprocal;
	sig = Pluck.ar(sig, trig, maxdelaytime , delay , decaytime , coef ) //fundamental
	+ Pluck.ar(sig, trig, maxdelaytime , delay/2 , decaytime , coef ); //octave higher
	Out.ar(0, Pan2.ar(sig , pan));
//Harpsichord based on Pluck Ugen
//By Zé Craum

}).add;`,
  },
  {
    name: 'harpsichord_simple',
    category: 'Keys',
    subcategory: 'Harpsichord',
    credit: 'Bruno Ruviaro, via SynthDEFaults (Ze Craum)',
    tags: ['pitched'],
    source: `// Source: https://sccode.org/1-5aD
// Author: Bruno Ruviaro, via SynthDEFaults (Ze Craum)
// Licence: GPL-3.0
SynthDef(\\harpsichord_simple, { arg out = 0, freq = 440, amp = 0.1, pan = 0;
    var env, snd;
	env = Env.perc(level: amp).kr(doneAction: 2);
	snd = Pulse.ar(freq, 0.25, 0.75);
	snd = snd * env;
	Out.ar(out, Pan2.ar(snd, pan));

//Simple and light harpsichord
//By Bruno Ruviaro
//https://github.com/brunoruviaro/SynthDefs-for-Patterns/blob/master/harpsichord.scd
}).add;`,
  },
  {
    name: 'dxkCheapPno',
    category: 'Keys',
    subcategory: 'Piano',
    credit: 'Derek Kwan',
    tags: ['pitched', 'resonator'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkPitched.scd
// Author: Derek Kwan
// Licence: GPL-3.0
//original work by jeff on 6/17/08 based on a James McCartney example
//found in the synthdefpool as cheappiano
//tweaked some things, like the trig for Decay2, various amp parameters, amp envelope
SynthDef(\\dxkCheapPno, { |t_trig=1, freq=440, amp=1, len=1, pan=0, out = 0, lopprop = 3|
	var output, n = 6, max = 0.04, min = 0.01, delay, pitch, detune, hammer;
	var midifreq = freq.cpsmidi;
	hammer = Decay2.ar(Trig.ar(t_trig, SampleDur.ir), 0.08, 0.04, LFNoise2.ar([2000,4000].asSpec.map(amp), 0.25));
	output = Mix.ar(Array.fill(3, { arg i;
			detune = #[-0.04, 0, 0.03].at(i);
			delay = (1/(midifreq + detune).midicps);
			CombL.ar(hammer, delay, delay, 50*amp)
		}) );

	output = HPF.ar(output,freq) * EnvGen.ar(Env.perc(0.01,len, amp, -1), doneAction:2);
	output = Pan2.ar(LPF.ar(output, lopprop * freq), pan);
	Out.ar(out, output);
}).add;`,
  },
  {
    name: 'blopp',
    category: 'Keys',
    subcategory: 'Synth',
    credit: 'Bjorn Westergard',
    tags: ['pitched'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/new_age_arp.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\blopp, { | freq = 440, sustain = 1, o = 1 |
var s = Splay.ar(Blip.ar(freq * [1.99,1,0.498,1.01,2.001], o),0.4).dup / 5;
s = s * XLine.ar(1,1/1000,sustain,doneAction:2);
s = RLPF.ar(s,XLine.ar(1/10000,1,0.001) * XLine.ar(2000,200,sustain/2), 0.8);
s = s * AmpComp.kr(freq) * 0.4;
Out.ar(0, s);
}).add;`,
  },
  {
    name: 'ch',
    category: 'Keys',
    subcategory: 'Synth',
    credit: 'Bjorn Westergard',
    tags: ['pitched', 'noise'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/new_age_arp.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\ch, { | decay = 3, amp = 1, freq = 440 |
f = WhiteNoise.ar;
f = LPF.ar(f, 12000);
//f = f+ DelayC.ar(f, 0.1,LFNoise2.ar(1/2).range(0.001,0.01));
f = HPF.ar(f, 4000, 0.05);
f = f * EnvGen.kr(Env.perc(0.01,decay*0.8), doneAction:2);
Out.ar(0, 15 * f.dup * amp);
}).add;`,
  },
  {
    name: 'dxkPulseADSR',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkPulseADSR, {|out = 0, freq = 440, amp = 1, pan = 0, width = 0.5,att = 0.01, decay = 0.3, sus = 0.5, rel = 1, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.adsr(att,decay,sus,rel),gate, doneAction: 2);
	sig = Pulse.ar(freq, width, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkPulseASR',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkPulseASR, {|out = 0, freq = 440, amp = 1, pan = 0, width = 0.5,att = 0.01,rel = 0.001, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.asr(att,1,rel),gate, doneAction: 2);
	sig = Pulse.ar(freq, width, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkPulseLinen',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
// Changed for DEViLBOX: curve default was the Symbol \\lin, which a SynthDef control cannot hold; 0 is linear (Env.asr ignores this argument, so the sound is unchanged)
SynthDef(\\dxkPulseLinen, {|out = 0, freq = 440, amp = 1, pan = 0, width = 0.5,att = 0.01, sus = 1, rel = 0.001, curve = 0, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.linen(att,sus,rel, 1, curve),gate, doneAction: 2);
	sig = Pulse.ar(freq, width, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkPulsePerc',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkPulsePerc, {|t_trig = 1, out = 0, freq = 440, amp = 1, pan = 0, width = 0.5,att = 0.01,rel = 1, curve = -4|
	var sig,env;
	env = EnvGen.ar(Env.perc(att,rel, 1, curve),t_trig, doneAction: 2);
	sig = Pulse.ar(freq, width, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkPulseSine',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkPulseSine, {|t_trig = 1, out = 0, freq = 440, amp = 1, pan = 0, width = 0.5,len = 1|
	var sig,env;
	env = EnvGen.ar(Env.sine(len),t_trig, doneAction: 2);
	sig = Pulse.ar(freq, width, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkPulseTriangle',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkPulseTriangle, {|t_trig = 1, out = 0, freq = 440, amp = 1, pan = 0, width = 0.5,len = 1|
	var sig,env;
	env = EnvGen.ar(Env.triangle(len),t_trig, doneAction: 2);
	sig = Pulse.ar(freq, width, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSawADSR',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSawADSR, {|out = 0, freq = 440, amp = 1, pan = 0, att = 0.01, decay = 0.3, sus = 0.5, rel = 1, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.adsr(att,decay,sus,rel),gate, doneAction: 2);
	sig = Saw.ar(freq, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSawASR',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSawASR, {|out = 0, freq = 440, amp = 1, pan = 0, att = 0.01,rel = 1, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.asr(att,1,rel),gate, doneAction: 2);
	sig = Saw.ar(freq, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSawLinen',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
// Changed for DEViLBOX: curve default was the Symbol \\lin, which a SynthDef control cannot hold; 0 is linear (Env.asr ignores this argument, so the sound is unchanged)
SynthDef(\\dxkSawLinen, {|out = 0, freq = 440, amp = 1, pan = 0, att = 0.01, sus = 1, rel = 1, curve = 0, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.asr(att,sus,rel,1, curve),gate, doneAction: 2);
	sig = Saw.ar(freq, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSawPerc',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSawPerc, {|t_trig = 1, out = 0, freq = 440, amp = 1, pan = 0, att = 0.01,rel = 1, curve = -4|
	var sig,env;
	env = EnvGen.ar(Env.perc(att,rel, 1, curve), t_trig, doneAction: 2);
	sig = Saw.ar(freq, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSawSine',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSawSine, {|t_trig = 1, out = 0, freq = 440, amp = 1, pan = 0, len = 1|
	var sig,env;
	env = EnvGen.ar(Env.sine(len), t_trig, doneAction: 2);
	sig = Saw.ar(freq, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSawTriangle',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSawTriangle, {|t_trig = 1, out = 0, freq = 440, amp = 1, pan = 0, len = 1|
	var sig,env;
	env = EnvGen.ar(Env.triangle(len), t_trig, doneAction: 2);
	sig = Saw.ar(freq, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSin2ADSR',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSin2ADSR, {|out = 0, freq = 440, detune = 0.01, amp = 1, pan = 0, att = 0.01, decay = 0.3, sus = 0.5, rel = 1, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.adsr(att,decay,sus,rel),gate, doneAction: 2);
	sig = SinOsc.ar([freq,freq*(1+detune)], 0, amp);
	sig = Mix.new(sig);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSin2ASR',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSin2ASR, {|out = 0, freq = 440, detune = 0.01, amp = 1, pan = 0, att = 0.01,rel = 1, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.asr(att,1,rel),gate, doneAction: 2);
	sig = SinOsc.ar([freq,freq*(1+detune)], 0, amp);
	sig = Mix.new(sig);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSin2Linen',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
// Changed for DEViLBOX: curve default was the Symbol \\lin, which a SynthDef control cannot hold; 0 is linear (Env.asr ignores this argument, so the sound is unchanged)
SynthDef(\\dxkSin2Linen, {|out = 0, freq = 440, detune = 0.01, amp = 1, pan = 0, att = 0.01, rel = 1, sus = 1, curve = 0, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.linen(att,sus,rel,1,curve),gate, doneAction: 2);
	sig = SinOsc.ar([freq,freq*(1+detune)], 0, amp);
	sig = Mix.new(sig);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSin2Perc',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSin2Perc, {|t_trig = 1, out = 0, freq = 440, detune = 0.01, amp = 1, pan = 0, att = 0.01,rel = 1, curve = -4|
	var sig,env;
	env = EnvGen.ar(Env.perc(att,rel, 1, curve), t_trig, doneAction: 2);
	sig = SinOsc.ar([freq,freq*(1+detune)], 0, amp);
	sig = Mix.new(sig);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSin2Sine',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSin2Sine, {|t_trig = 1, out = 0, freq = 440, detune = 0.01, amp = 1, pan = 0, len = 1|
	var sig,env;
	env = EnvGen.ar(Env.sine(len), t_trig, doneAction: 2);
	sig = SinOsc.ar([freq,freq*(1+detune)], 0, amp);
	sig = Mix.new(sig);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSin2Triangle',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSin2Triangle, {|t_trig = 1, out = 0, freq = 440, detune = 0.01, amp = 1, pan = 0, len = 1|
	var sig,env;
	env = EnvGen.ar(Env.triangle(len), t_trig, doneAction: 2);
	sig = SinOsc.ar([freq,freq*(1+detune)], 0, amp);
	sig = Mix.new(sig);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSinADSR',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSinADSR, {|out = 0, freq = 440, amp = 1, pan = 0, att = 0.01, decay = 0.3, sus = 0.5, rel = 1, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.adsr(att,decay,sus,rel),gate, doneAction: 2);
	sig = SinOsc.ar(freq, 0, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSinASR',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSinASR, {|out = 0, freq = 440, amp = 1, pan = 0, att = 0.01,rel = 1, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.asr(att,1,rel),gate, doneAction: 2);
	sig = SinOsc.ar(freq, 0, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSinLinen',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
// Changed for DEViLBOX: curve default was the Symbol \\lin, which a SynthDef control cannot hold; 0 is linear (Env.asr ignores this argument, so the sound is unchanged)
SynthDef(\\dxkSinLinen, {|out = 0, freq = 440, amp = 1, pan = 0, att = 0.01, sus = 1, rel = 1, curve = 0, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.linen(att,sus,rel, 1, curve),gate, doneAction: 2);
	sig = SinOsc.ar(freq, 0, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSinPerc',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSinPerc, {|t_trig = 1, out = 0, freq = 440, amp = 1, pan = 0, att = 0.001,rel = 1, curve = -4|
	var sig,env;
	env = EnvGen.ar(Env.perc(att,rel, 1, curve),t_trig, doneAction: 2);
	sig = SinOsc.ar(freq, 0, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSinSine',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSinSine, {|t_trig = 1, out = 0, freq = 440, amp = 1, pan = 0, len = 1|
	var sig,env;
	env = EnvGen.ar(Env.sine(len),t_trig, doneAction: 2);
	sig = SinOsc.ar(freq, 0, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkSinTriangle',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkSinTriangle, {|t_trig = 1, out = 0, freq = 440, amp = 1, pan = 0, len = 1|
	var sig,env;
	env = EnvGen.ar(Env.triangle(len),t_trig, doneAction: 2);
	sig = SinOsc.ar(freq, 0, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkVarSawADSR',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkVarSawADSR, {|out = 0, freq = 440, amp = 1, pan = 0, width = 0.5, att = 0.01, decay = 0.3, sus = 0.5, rel = 1, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.adsr(att,decay,sus,rel),gate, doneAction: 2);
	sig = VarSaw.ar(freq, 0, width, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkVarSawASR',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkVarSawASR, {|out = 0, freq = 440, amp = 1, pan = 0, width = 0.5,att = 0.01,rel = 0.001, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.asr(att,1,rel),gate, doneAction: 2);
	sig = VarSaw.ar(freq, 0, width, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkVarSawLinen',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
// Changed for DEViLBOX: curve default was the Symbol \\lin, which a SynthDef control cannot hold; 0 is linear (Env.asr ignores this argument, so the sound is unchanged)
SynthDef(\\dxkVarSawLinen, {|out = 0, freq = 440, amp = 1, pan = 0, width = 0.5,att = 0.01, sus = 1, rel = 0.001, curve = 0, gate = 1|
	var sig,env;
	env = EnvGen.ar(Env.linen(att,sus,rel, 1, curve),gate, doneAction: 2);
	sig = VarSaw.ar(freq, 0, width, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkVarSawPerc',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkVarSawPerc, {|t_trig = 1, out = 0, freq = 440, amp = 1, pan = 0, width = 0.5,att = 0.01,rel = 1, curve = -4|
	var sig,env;
	env = EnvGen.ar(Env.perc(att,rel, 1, curve), t_trig, doneAction: 2);
	sig = VarSaw.ar(freq, 0,width, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkVarSawSine',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkVarSawSine, {|t_trig = 1, out = 0, freq = 440, amp = 1, pan = 0, width = 0.5, len = 1|
	var sig,env;
	env = EnvGen.ar(Env.sine(len), t_trig, doneAction: 2);
	sig = VarSaw.ar(freq, 0,width, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'dxkVarSawTriangle',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkVarSawTriangle, {|t_trig = 1, out = 0, freq = 440, amp = 1, pan = 0, width = 0.5, len = 1|
	var sig,env;
	env = EnvGen.ar(Env.triangle(len), t_trig, doneAction: 2);
	sig = VarSaw.ar(freq, 0,width, amp);
	sig = Pan2.ar(sig, pan);
	Out.ar(out,sig*env);
	}).add;`,
  },
  {
    name: 'saw',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Bjorn Westergard',
    tags: ['pitched'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/plazy.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\saw, {|freq = 440, sustain = 1, gate = 1|
var tone,env,wenv;
env = Env.adsr(0.02, 0.2, 0.25, 1, 1, -4);
wenv = Env.adsr(0.6, 0.2, 0.5, 1, 1, -4);
tone = VarSaw.ar(freq * [1,2.001,1/3], width: EnvGen.kr(wenv, gate, doneAction: 2)).sum / 5;
//tone = MoogLadder.ar(tone, MouseX.kr(20,2000), 0.1);
tone = tone * EnvGen.kr(env, gate, doneAction: 2);
Out.ar(0,tone.dup);
}).add;`,
  },
  {
    name: 'sine_simple',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Ze Craum, via SynthDEFaults (Ze Craum)',
    tags: ['pitched'],
    source: `// Source: https://sccode.org/1-5aD
// Author: Ze Craum, via SynthDEFaults (Ze Craum)
// Licence: GPL-3.0
SynthDef(\\sine_simple, {
//A really simple sinusoidal sine wave synth
	|amp=0.1, freq=440, pan=0, atk = 0.001, sus = 1, rel = 0.01|
	var env, sig;
	env = EnvGen.kr(Env.linen(atk, sus, rel), doneAction:2);
	sig = SinOsc.ar(freq);
	sig = sig * env;
	Out.ar(0, Pan2.ar(sig, pan, amp));
//By Zé Craum
}).add;`,
  },
  {
    name: 'sinenv',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'theseanco',
    tags: ['pitched'],
    source: `// Source: https://github.com/theseanco/awesome-synthdefs/blob/master/ExampleUser/SynthDefs/ExampleUser_SynthDefs.scd
// Author: theseanco
// Licence: CC0-1.0
SynthDef(\\sinenv,
	{
		arg freq = 440, atk = 0.01, sus = 0.1, rel = 0.3, out = 0, pan = 0, amp = 0.4;
		var sig, env;
		sig = SinOsc.ar(freq,0,1);
		env = EnvGen.ar(Env.linen(atk,sus,rel),doneAction:2);
		sig = sig * env;
		Out.ar(out,Pan2.ar(sig,pan,amp));
}).add;`,
  },
  {
    name: 'sm_pulse',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Julian Rohrhuber and Renate Wieser',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/research_and_tools/SeminaireMusical.scd
// Author: Julian Rohrhuber and Renate Wieser
// Licence: GPL-3.0
SynthDef("sm_pulse", { arg freq=440, amp=0.5;
	var u;
	amp = AmpComp.kr(freq) * amp;
	u = Pulse.ar(freq, Rand(0.3, 0.5), 0.3);
	Out.ar(0,
		Pan2.ar(
			u * EnvGen.ar(Env.perc(0.03, Rand(0.3, 2), amp), doneAction:2),
			Rand(-0.5, 0.5)
		)
	)

}).add;`,
  },
  {
    name: 'sm_referenceTone',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Julian Rohrhuber and Renate Wieser',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/research_and_tools/SeminaireMusical.scd
// Author: Julian Rohrhuber and Renate Wieser
// Licence: GPL-3.0
SynthDef("sm_referenceTone", { arg freq=440, amp=0.5, gate=1.0;
	var u;
	amp = AmpComp.kr(freq) * amp * 0.5;
	u = Pulse.ar(freq * [0.5, 1] +.t [Rand(0.2, 0.5), Rand(0.2, 0.5).neg],
		LFNoise1.kr(0.11, 0.05, 0.4), 0.15).sum;
	u = RLPF.ar(u, LFNoise2.kr(0.3, 0.2, 1) * 5000, 0.5);
	Out.ar(0,
		u * EnvGen.ar(Env.asr(1.0, amp, 1.0), gate, doneAction:2)
	)

}).add;`,
  },
  {
    name: 'sm_sine',
    category: 'Leads',
    subcategory: 'Basic',
    credit: 'Julian Rohrhuber and Renate Wieser',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/research_and_tools/SeminaireMusical.scd
// Author: Julian Rohrhuber and Renate Wieser
// Licence: GPL-3.0
SynthDef("sm_sine", { arg freq=440, amp=0.5;
	amp = AmpComp.kr(freq) * amp;
	Out.ar(0,
		Pan2.ar(
			SinOsc.ar(freq) * EnvGen.ar(Env.perc(0.03, Rand(0.3, 2), amp), doneAction:2),
			Rand(-0.5, 0.5)
		)
	)

}).add;`,
  },
  {
    name: 'dxkDesyp1',
    category: 'Leads',
    subcategory: 'Synth',
    credit: 'Derek Kwan',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkPitched.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkDesyp1, {|gate = 1, freq = 440, att = 0.001, dec = 0.001, sus = 0.75, rel = 0.125, lfofreq = 3, lopfreq = 800, rq = 0.5,
	detune1 = 12, detune2 = 8, amp = 1, pan = 0, out = 0|
	var env = EnvGen.ar(Env.adsr(att, dec, sus, rel, amp), gate, doneAction:2);
	var nvoices1 = 5, nvoices2 = 7;

	var osc1 = {
		var m = 2**(detune1/1200).rand2;
		var lfo = SinOsc.ar(lfofreq.rand).range(0,1);
		DelayC.ar(LFSaw.ar(m * freq/2), 0.02, freq.reciprocal.rand * lfo);
	}.dup(nvoices1);

	var osc2 = {
		var m = 2**(detune2/1200).rand2;
		var lfo = SinOsc.ar(lfofreq.rand).range(0,1);
		DelayC.ar(LFSaw.ar(m * freq), 0.02, freq.reciprocal.rand * lfo);
	}.dup(nvoices2);

	var output = BLowPass4.ar(osc1, lopfreq, rq) + osc2 / 4;
	output = Pan2.ar(output*env, pan);
	Out.ar(out, output);
}).add;`,
  },
  {
    name: 'mrostinato',
    category: 'Leads',
    subcategory: 'Synth',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\mrostinato,{|out= 0 freq = 440 amp = 0.1 gate=1 lforate = 10 lfowidth= 0.5 pan = 0.0|

	var lfo, pulse, filter, env;

	lfo = LFTri.kr(lforate,Rand(0,2.0)!3);

	pulse = Pulse.ar(freq*[1,1.01,0.5],lfo*lfowidth+0.5);

	env = EnvGen.ar(Env.adsr(0.01,0.05,0.5,0.1),gate,doneAction:2);

	Out.ar(out,Pan2.ar(Mix(pulse)*env*amp,pan));

}).add;`,
  },
  {
    name: 'ressquares',
    category: 'Leads',
    subcategory: 'Synth',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\ressquares,{|out= 0 freq = 440 amp = 0.1 gate=1 cutoff=8000 rq=0.8 pan=(-0.1)|

	var pulse, filter, env;

	//2 cents detune for second oscillator
	pulse = Mix(Pulse.ar( ((freq.cpsmidi)+[0,0.02]).midicps, 0.5))*0.5;

	filter =  BLowPass.ar(pulse,100+cutoff,rq);

	env = EnvGen.ar(Env.adsr(0.002,0.1,1.0,0.2),gate,doneAction:2);

	Out.ar(out,Pan2.ar(filter*env*amp,pan));

}).add;`,
  },
  {
    name: 'singleoscillatorwobble',
    category: 'Leads',
    subcategory: 'Synth',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\singleoscillatorwobble,{|out= 0 freq = 440 amp = 1.0 gate=1 lforate = 10 lfowidth= 0.5 cutoff= 12000 rq=0.5 pan=0.0|

	var lfo, pulse, filter, env;

	lfo = LFTri.kr(lforate,Rand(0,2.0)!2);

	pulse = Pulse.ar(freq*(1.0+(lfowidth*lfo)),0.5);

	filter = RLPF.ar(pulse,cutoff,rq);

	env = EnvGen.ar(Env.adsr(0.01,0.0,1.0,0.5),gate,doneAction:2);

	Out.ar(out,Pan2.ar(filter*env*amp*0.5,pan));

}).add;`,
  },
  {
    name: 'situationsynth',
    category: 'Leads',
    subcategory: 'Synth',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\situationsynth,{|out= 0 freq = 440 amp = 0.1 gate=1 cutoff=8000 rq=0.8 lfowidth=0.001 lforate= 3.3 pan=(-0.1)|

	var pulse, filter, env, filterenv, lfo;

	lfo = LFTri.kr(lforate,Rand(0,2.0)!2);

	pulse = Mix(Pulse.ar((((freq.cpsmidi)+[0,0.14])+(lfo*lfowidth)).midicps,[0.5,0.51]+(lfowidth*lfo)))*0.5;

	filterenv = EnvGen.ar(Env([0.0,1.0,0.3,0.0],[0.005,0.57,0.1],-3));

	filter =  RLPF.ar(pulse,100+(filterenv*cutoff),rq);

	env = EnvGen.ar(Env.adsr(0.002,0.57,1.0,0.3),gate,doneAction:2);

	Out.ar(out,Pan2.ar(filter*env*amp,pan));

}).add;`,
  },
  {
    name: 'spacetheremin',
    category: 'Leads',
    subcategory: 'Synth',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\spacetheremin,{|out= 0 freq = 440 amp = 0.1 gate=1 lforate = 6 lfowidth= 0.5 cutoff= 4000 rq=0.25 lagTime=0.1 pan=0.0|

	var lfo, osc, filter, env;

	lfo = LFTri.kr(lforate+(LFNoise1.kr(5,0.3,0.3)),Rand(0,2.0));

	osc = Saw.ar((freq.lag(lagTime).cpsmidi+(lfo*lfowidth)).midicps,0.5);

	filter = BLowPass4.ar(osc,cutoff.lag(lagTime*4),rq);

	env = EnvGen.ar(Env.adsr(0.6,0.0,1.0,0.05),gate,doneAction:2);

	Out.ar(out,Pan2.ar(filter*env*amp.lag(lagTime*4),pan));

}).add;`,
  },
  {
    name: 'synchronicity',
    category: 'Leads',
    subcategory: 'Synth',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\synchronicity,{|out= 0 freq = 440 amp = 0.1 gate=1 cutoff=8000 rq=0.2 pan=0.0|

	var pulse, filter, env, syncfreq;

	syncfreq = EnvGen.ar(Env([1,5,1],[0.04,0.9]))*freq;

	pulse = SyncSaw.ar(freq,syncfreq);

	filter = BLowPass.ar(pulse,cutoff,rq);

	env = EnvGen.ar(Env.adsr(0.01,0.0,1.0,0.1),gate,doneAction:2);

	Out.ar(out,Pan2.ar(filter*env*amp,pan));

}).add;`,
  },
  {
    name: 'winwoodlead',
    category: 'Leads',
    subcategory: 'Synth',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\winwoodlead,{|out= 0 freq = 440 amp = 0.1 gate=1 cutoff=8000 rq=0.8 lfowidth=0.01 lforate= 8 lagamount=0.01 pan=0.0|

	var pulse, filter, env, lfo;

	lfo = LFTri.kr(lforate,Rand(0,2.0)!2);

	pulse = Mix(Pulse.ar((freq.lag(lagamount))*[1,1.001]*(1.0+(lfowidth*lfo)),[0.2,0.19]))*0.5;

	filter =  RLPF.ar(pulse,cutoff,rq);

	//remove low end
	filter = BLowShelf.ar(filter,351,1.0,-9);

	env = EnvGen.ar(Env.adsr(0.01,0.0,0.9,0.05),gate,doneAction:2);

	Out.ar(out,Pan2.ar(filter*env*amp,pan));

}).add;`,
  },
  {
    name: 'dxkClik',
    category: 'Misc',
    subcategory: 'Experimental',
    credit: 'Derek Kwan',
    tags: ['percussive'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSynthsMisc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkClik, {|t_trig = 1, samplen = 1,  amp = 1, pan = 0, out = 0|
	var output, failsafe, filtput;
	output = Trig.ar(t_trig, samplen*SampleDur.ir);
	output = output * amp;
	failsafe = FreeSelf.kr(Trig.kr(t_trig) * (amp <= 0));
	DetectSilence.ar(output, time: 0.01, doneAction: 2);
	output = Pan2.ar(output, pan);
	Out.ar(out, output);
}).add;`,
  },
  {
    name: 'dxkClikFilt',
    category: 'Misc',
    subcategory: 'Experimental',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSynthsMisc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkClikFilt, {|t_trig = 1, samplen = 1, freq = 440, rq = 0.1, amp = 1, pan = 0, out = 0|
	var output, failsafe, filtput;
	output = Trig.ar(t_trig, samplen*SampleDur.ir);
	output = output * amp;
	output = BPF.ar(output, freq, rq);
	failsafe = FreeSelf.kr(Trig.kr(t_trig) * (amp <= 0));
	DetectSilence.ar(output, time: 0.1, doneAction: 2);
	output = Pan2.ar(output, pan);
	Out.ar(out, output);
}).add;`,
  },
  {
    name: 'dynamik',
    category: 'Misc',
    subcategory: 'Experimental',
    credit: 'Bjorn Westergard',
    tags: ['pitched'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/steppah.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\dynamik, {|freq = 440, sustain = 1, gate = 1, start = 1, end = 1|
var tone,env,wenv;
freq = freq * [1,1.01];
env = Env.adsr(0.03, 1/8, 0.9, 0.01, 1, -4);
tone = LFCub.ar(freq);
//tone = tone * LFPulse.ar(freq, width: 0.1).range(1,XLine.ar(1,2,sustain));
tone = (tone * 1.3).tanh;
tone = tone * EnvGen.kr(env, gate, doneAction: 2) * XLine.ar(start,end,sustain) * (2/3);
tone = tone * SinOsc.ar((4/3)/TempoClock.default.tempo).range(0,1);
Out.ar(0,tone);
}).add;`,
  },
  {
    name: 'impulsetrain1',
    category: 'Misc',
    subcategory: 'Experimental',
    credit: 'Nick Collins',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/pieces/autohausen.scd
// Author: Nick Collins
// Licence: GPL-3.0
// Changed for DEViLBOX: numChannels was a file-level variable (var numChannels=2) in autohausen.scd; declared locally
SynthDef(\\impulsetrain1, {arg freq=440, amp=0.1,attack=0.01, sustain=0.1, decay=0.01,pan=0.0, bandwidth=100;
var source, filter, env, numChannels = 2;

env= EnvGen.ar(Env([0,1,1,0],[attack, sustain, decay]), doneAction:2);

source= Impulse.ar(freq);

filter= BPF.ar(source*env*amp*10,freq,bandwidth/freq);

Out.ar(0,PanAz.ar(numChannels,filter,pan))
}).add;`,
  },
  {
    name: 'oscirator1',
    category: 'Misc',
    subcategory: 'Experimental',
    credit: 'Bjorn Westergard',
    tags: ['pitched'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/glitch_funk.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\oscirator1,
        { |freq, len|
        var osc, env, mod, filter, filterenv;

        env = EnvGen.kr(Env([0,0.8,0.5,0.3,0], [0.01, 0.1, 0.04, (len-0.15)], -4),
doneAction: 2);
        filter = VarSaw.ar(freq) * env;

        Out.ar(0, filter!2);
        }).add;`,
  },
  {
    name: 'oscirator2',
    category: 'Misc',
    subcategory: 'Experimental',
    credit: 'Bjorn Westergard',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/glitch_funk.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\oscirator2,
        { |freq, len|
        var osc, env, mod, filter, filterenv, out;

        env = EnvGen.kr(Env.triangle(len*2, 0.8), doneAction: 2);
        mod = VarSaw.ar((env**8)+freq, 0.5);
        osc = SinOscFB.ar(freq, mod);
        filterenv = EnvGen.kr(Env.sine(len+0.4, 1));
        filter = RLPF.ar(osc, (filterenv**4)+freq,
0.3).ring2(Line.kr(SinOsc.kr(0.1,0,1.1, 1.2),0,len*2)).tanh;

        out = Pulse.ar(freq, width: 0.3)*env* 0;

        Out.ar(0, out!2);
        }).add;`,
  },
  {
    name: 'scansynth1',
    category: 'Misc',
    subcategory: 'Experimental',
    credit: 'Bjorn Westergard',
    tags: ['pitched', 'noise', 'subtractive'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/scanned_chilltap.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\scansynth1, { arg out=0, amp=0.1, gate=1, pan=0, freq=200;
    var in, ou;
    var spring = (0.1).dup(35);
    var damp = (0.0564812).dup(35);
    var springs;
    var sel;
    in = LPF.ar(LocalIn.ar(1), XLine.ar(0.1,4,0.3)) * 0.97 + (LPF.ar(Trig.ar(gate, 0.01),200) * WhiteNoise.ar.range(0.98,1));
    ou = in;
    springs = spring.collect { arg spr, i;
        ou = Spring.ar(ou, spr, damp[i]);
    };
    LocalOut.ar(ou);
    sel = VarSaw.ar(freq * [0.999,1,3/2,3.001/2,4,0.499,2,1.01] * 0.5, width: LFNoise2.ar(1/2).range(0.2,0.5)).range(0, spring.size-1);
    ou = Splay.ar(SelectX.ar(sel, springs), 1);
    ou = ou * EnvGen.ar(\\adsr.kr(Env.adsr(0.3,0.1,0.8,0.1)),gate,doneAction:2);
    ou = Pan2.ar(ou, pan, amp);
	Out.ar(out, RLPF.ar(ou, XLine.ar(200,2000,3)));
}).add;`,
  },
  {
    name: 'sinarpegg1',
    category: 'Misc',
    subcategory: 'Experimental',
    credit: 'Nick Collins',
    tags: ['pitched', 'resonator'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/pieces/autohausen.scd
// Author: Nick Collins
// Licence: GPL-3.0
// Changed for DEViLBOX: numChannels was a file-level variable (var numChannels=2) in autohausen.scd; declared locally
SynthDef(\\sinarpegg1, {arg freq=440, amp=0.1,attack=0.01, sustain=0.1, decay=0.01,pan=0.0;
var source, filter, env, numChannels = 2;

source= SinOsc.ar(EnvGen.kr(Env([1,2,3,4,5,6]*freq,(0.2*attack).dup(5))));

filter= CombN.ar(source*EnvGen.kr(Env([1,1,0],[attack,0.01])),0.025,0.025,5);

env= EnvGen.kr(Env([0,0,1,1,0],[attack, 0.01,sustain, decay]), doneAction:2);

Out.ar(0,PanAz.ar(numChannels,filter*env*0.5*amp,pan))
}).add;`,
  },
  {
    name: 'sm_click',
    category: 'Misc',
    subcategory: 'Experimental',
    credit: 'Julian Rohrhuber and Renate Wieser',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/research_and_tools/SeminaireMusical.scd
// Author: Julian Rohrhuber and Renate Wieser
// Licence: GPL-3.0
SynthDef("sm_click", { arg freq=440, rate=1, amp=0.5;
	var u;
	amp = AmpComp.kr(freq) * amp;
	u = SinOsc.ar(freq) * Decay.kr(Impulse.kr(rate, 0, 40), 0.002, 0.04);
	Out.ar(0,
		Pan2.ar(
			u * EnvGen.ar(Env.linen(0, min(2, IRand(4, 8) / rate), 0.1, amp), doneAction:2),
			Rand(-0.5, 0.5)
		)
	)

}).add;`,
  },
  {
    name: 'sm_count',
    category: 'Misc',
    subcategory: 'Experimental',
    credit: 'Julian Rohrhuber and Renate Wieser',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/research_and_tools/SeminaireMusical.scd
// Author: Julian Rohrhuber and Renate Wieser
// Licence: GPL-3.0
SynthDef("sm_count", { arg freq=440, rate=1, count=1, amp=0.5;
	var u, trigs;
	amp = AmpComp.kr(freq) * amp;
	trigs = TDuty.ar(1/rate, 0, Dseries(1, 0, count));
	u = SinOsc.ar(freq) * Decay.ar(trigs * 40, 0.002, 0.04);
	Out.ar(0,
		Pan2.ar(u * EnvGen.ar(Env.linen(0, count/rate + 0.5, 0), 1, amp, doneAction:2),
			Rand(-0.5, 0.5)
		)
	)

}).add;`,
  },
  {
    name: 'swoop',
    category: 'Misc',
    subcategory: 'Experimental',
    credit: 'Bjorn Westergard',
    tags: ['pitched'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/oilstain.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\swoop, {|freq = 400, dur = 1, sf = 20000, ef = 20000, sa = 1, ea = 0.2|
var tone,freq_env;
freq = (freq.cpsmidi + (LFNoise2.kr(12).range(-1,1) * (1/8))).midicps;
freq = freq * [1,1.001];
tone = LFPar.ar(freq * [1,1.0002], width: 0.05) * 0.3;
tone = tone * XLine.ar(0.0001,1,0.005);
tone = tone * XLine.kr(sa,ea,dur,doneAction:2);
freq_env = XLine.ar(sf,ef,dur);
tone = RLPF.ar(tone,freq_env, XLine.ar(0.8,0.2,dur)) /2;
Out.ar(0, tone);
}).add;`,
  },
  {
    name: 'zap',
    category: 'Misc',
    subcategory: 'Experimental',
    credit: 'Bjorn Westergard',
    tags: ['percussive'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/chill_fm.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\zap, {|amp = 1, s = 20000, f = 10, t = 0.1|

Out.ar(0, amp * SinOsc.ar(XLine.ar(s,f,t,doneAction:2)).dup);
}).add;`,
  },
  {
    name: 'dxkBrownNoiseBP',
    category: 'Misc',
    subcategory: 'Noise',
    credit: 'Derek Kwan',
    tags: ['pitched', 'noise'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkBrownNoiseBP, {
	arg out = 0, amp = 1, rq = 1, freq = 440, pan = 0, gate = 1, att = 0.01, rel = 0.01, curve = -4;
	var env = EnvGen.ar(Env.asr(att, 1, rel, curve), gate, doneAction: 2);
	var noise = BrownNoise.ar();
	noise = BPF.ar(noise, freq, rq);
	noise = Pan2.ar(noise, pan, amp);
	Out.ar(out, noise*env);
}).add;`,
  },
  {
    name: 'dxkPinkNoiseBP',
    category: 'Misc',
    subcategory: 'Noise',
    credit: 'Derek Kwan',
    tags: ['pitched', 'noise'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkPinkNoiseBP, {
	arg out = 0, amp = 1, rq = 1, freq = 440, pan = 0, gate = 1, att = 0.01, rel = 0.01, curve = -4;
	var env = EnvGen.ar(Env.asr(att, 1, rel, curve), gate, doneAction: 2);
	var noise = PinkNoise.ar();
	noise = BPF.ar(noise, freq, rq);
	noise = Pan2.ar(noise, pan, amp);
	Out.ar(out, noise*env);
}).add;`,
  },
  {
    name: 'dxkWhiteNoiseBP',
    category: 'Misc',
    subcategory: 'Noise',
    credit: 'Derek Kwan',
    tags: ['pitched', 'noise'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSimpleOsc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkWhiteNoiseBP, {
	arg out = 0, amp = 1, rq = 1, freq = 440, pan = 0, gate = 1, att = 0.01, rel = 0.01, curve = -4;
	var env = EnvGen.ar(Env.asr(att, 1, rel, curve), gate, doneAction: 2);
	var noise = WhiteNoise.ar();
	noise = BPF.ar(noise, freq, rq);
	noise = Pan2.ar(noise, pan, amp);
	Out.ar(out, noise*env);
}).add;`,
  },
  {
    name: 'dxkWNoiseBPFADSR',
    category: 'Misc',
    subcategory: 'Noise',
    credit: 'Derek Kwan',
    tags: ['pitched', 'noise'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSynthsMisc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkWNoiseBPFADSR, {|gate = 1, freq= 440, rq = 0.1, att = 0.01, decay = 0.3, suslvl = 0.5, rel =1, amp = 1, pan = 0, out =0|
	var env, output, noise;

	noise = WhiteNoise.ar();
	env = EnvGen.ar(Env.adsr(att,decay,suslvl,rel),gate, doneAction: 2);
	output = BPF.ar(noise, freq, rq, amp);
	output = output * env;
	output = Pan2.ar(output, pan);
	Out.ar(out, output); 
}).add;`,
  },
  {
    name: 'dxkWNoizBPFASR',
    category: 'Misc',
    subcategory: 'Noise',
    credit: 'Derek Kwan',
    tags: ['pitched', 'noise'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSynthsMisc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkWNoizBPFASR, {|gate = 1, freq = 440, rq = 0.1, att = 0.001, rel = 0.001, amp = 1, pan =0, out = 0|
	var env, output, noise;
	noise = WhiteNoise.ar();
	env = EnvGen.ar(Env.asr(att, 1, rel), gate, doneAction: 2);
	output = BPF.ar(noise, freq, rq, amp);
	output = output * env;
	output = Pan2.ar(output, pan);
	Out.ar(out, output); 
}).add;`,
  },
  {
    name: 'dxkWNoizBPFPerc',
    category: 'Misc',
    subcategory: 'Noise',
    credit: 'Derek Kwan',
    tags: ['pitched', 'noise'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkSynthsMisc.scd
// Author: Derek Kwan
// Licence: GPL-3.0
SynthDef(\\dxkWNoizBPFPerc, {|gate = 1, freq = 440, rq = 0.1, att = 0.01, rel = 1, curve = -4, amp = 1, pan =0, out = 0|
	var env, output, noise;
	noise = WhiteNoise.ar();
	env = EnvGen.ar(Env.perc(att,rel, 1, curve),gate, doneAction: 2);
	output = BPF.ar(noise, freq, rq, amp);
	output = output * env;
	output = Pan2.ar(output, pan);
	Out.ar(out, output); 
}).add;`,
  },
  {
    name: 'pitchednoise',
    category: 'Misc',
    subcategory: 'Noise',
    credit: 'Nick Collins',
    tags: ['pitched', 'noise'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/pieces/autohausen.scd
// Author: Nick Collins
// Licence: GPL-3.0
// Changed for DEViLBOX: numChannels was a file-level variable (var numChannels=2) in autohausen.scd; declared locally
SynthDef(\\pitchednoise, {arg freq=440, amp=0.1,attack=0.01, sustain=0.1, decay=0.01,pan=0.0, bandwidth=100;
var source, filter, env, numChannels = 2;

env= EnvGen.ar(Env([0,1,1,0],[attack, sustain, decay]), doneAction:2);

source= WhiteNoise.ar;

filter= BPF.ar(source*env*2*amp,freq,bandwidth/freq);

Out.ar(0,PanAz.ar(numChannels,filter,pan))
}).add;`,
  },
  {
    name: 'sm_noise',
    category: 'Misc',
    subcategory: 'Noise',
    credit: 'Julian Rohrhuber and Renate Wieser',
    tags: ['pitched', 'noise'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/research_and_tools/SeminaireMusical.scd
// Author: Julian Rohrhuber and Renate Wieser
// Licence: GPL-3.0
SynthDef("sm_noise", { arg freq=440, amp=0.5;
	var u;
	amp = AmpComp.kr(freq) * amp;
	u = BPF.ar(PinkNoise.ar(20), freq, Rand(0.1, 0.005));
	Out.ar(0,
		Pan2.ar(
			u * EnvGen.ar(
				Env.linen(Rand(0.03, 0.2), Rand(0.3, 2), Rand(0.3, 0.8), amp),
				doneAction:2
			),
			Rand(-0.5, 0.5)
		)
	)

}).add;`,
  },
  {
    name: 'blips1',
    category: 'Misc',
    subcategory: 'Retro',
    credit: 'Bruno Ruviaro, via SynthDEFaults (Ze Craum)',
    tags: ['pitched'],
    source: `// Source: https://sccode.org/1-5aD
// Author: Bruno Ruviaro, via SynthDEFaults (Ze Craum)
// Licence: GPL-3.0
SynthDef(\\blips1, {arg out = 0, freq = 25, numharm = 10, atk = 0.01, rel = 1, amp = 0.1, pan = 0.5, beatsPercentage = 1.001;
	var snd, env;
	env = Env.perc(atk, rel, amp).kr(doneAction: Done.freeSelf);
	snd = LeakDC.ar(Mix(Blip.ar([freq, freq*beatsPercentage], numharm, env)));
	Out.ar(out, Pan2.ar(snd, pan));

//80's like synth
//By Bruno Ruviaro
//https://github.com/brunoruviaro/SynthDefs-for-Patterns/blob/master/blips.scd
//Edits by Zé Craum
}).add;`,
  },
  {
    name: 'ping',
    category: 'Misc',
    subcategory: 'Retro',
    credit: 'Bjorn Westergard',
    tags: ['pitched'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/sendtrig.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\ping, {|freq = 50|
var tone = SinOsc.ar(freq * [1,1.001]);
tone = tone * XLine.kr(1/2,1/1000,3,doneAction:2);
Out.ar(0,tone);
}).add;`,
  },
  {
    name: 'sine_vintage',
    category: 'Misc',
    subcategory: 'Retro',
    credit: 'Ze Craum, via SynthDEFaults (Ze Craum)',
    tags: ['pitched', 'noise'],
    source: `// Source: https://sccode.org/1-5aD
// Author: Ze Craum, via SynthDEFaults (Ze Craum)
// Licence: GPL-3.0
SynthDef(\\sine_vintage, {
//Crude simulation of old sinusoidal generators - with vibrato and high noise floor
	|amp=0.2, freq=440, pan=0, atk = 0.001, sus = 2, rel = 0.01,
	vrate = 2, vdepth = 0.002, vdelay = 0.1, vonset = 0, vrateVariation = 0.1, vdepthVariation = 0.1 /*vibrato arguments*/,
	noiseAmp = 0.2|
	var env, sig, vibrato;
	env = EnvGen.kr(Env.linen(atk, sus, rel), doneAction:2);
	vibrato = Vibrato.kr(DC.kr(freq), DC.kr(vrate), DC.kr(vdepth), DC.kr(vdelay), DC.kr(vonset), DC.kr(vrateVariation), DC.kr(vdepthVariation));
	sig = SinOsc.ar(vibrato);
	sig = sig + PinkNoise.ar(noiseAmp);
	sig = sig * env;
	Out.ar(0, Pan2.ar(sig, pan, amp));
//By Zé Craum
}).add;`,
  },
  {
    name: 'deepsea',
    category: 'Misc',
    subcategory: 'Texture',
    credit: 'Julian Rohrhuber',
    tags: ['percussive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/pieces/deap_sea.scd
// Author: Julian Rohrhuber
// Licence: GPL-3.0
SynthDef("deepsea", { arg out, pan=0, amp=0.1, variation=0.9;
	var dt, n, freq, mul, t, u;
	n = Rand(7, 46);
	dt = 25.0 + Rand(-1.7, 1.7);
	dt = dt + LFNoise2.kr(2, variation) * 0.001;
	freq = 901 + Rand(0, 65);
	t = Impulse.ar(dt.reciprocal, 0, 100);
	mul = PulseCount.ar(t) < n;
	u = BPF.ar(mul * t, freq, 0.1);
	u = BPF.ar(u, freq, 0.2);
	DetectSilence.ar(u, doneAction:2);
	Out.ar(out, Pan2.ar(u, pan, amp));
}).add;`,
  },
  {
    name: 'dess',
    category: 'Misc',
    subcategory: 'Texture',
    credit: 'Bjorn Westergard',
    tags: ['pitched'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/verb_snap.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\dess,
{
arg freq = 440;
var tone, env, envdef;
envdef = Env.new([0, 1, 0.9, 0], [0.5, 0.5, 1] * 0.3,[-5, 0, -5]);
env = XLine.ar(1,1/1000,0.1,doneAction:2);
tone = Pulse.ar(freq) * env * AmpComp.kr(freq);
Out.ar(0, tone.dup);
}).add;`,
  },
  {
    name: 'goeysynth',
    category: 'Misc',
    subcategory: 'Texture',
    credit: 'Nick Collins',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/pieces/aftergoeyvaerts.scd
// Author: Nick Collins
// Licence: GPL-3.0
SynthDef(\\goeysynth, {
arg freq=440,amp=0.1, sustain=0.1, pan=0.0;
var source, env;

source= LPF.ar(Mix(LFPar.ar(freq*[0.999,1.001],0,amp)).distort,EnvGen.kr(Env([10000,2000,4000,1000],[0.005,Rand(0.009,0.05),0.005])));

env= EnvGen.kr(Env([0,1,0.4,0.7,0],[Rand(0.001,0.005),0.005,0.005,sustain]), doneAction:2);

Out.ar(0,Pan2.ar(source*env,pan))

}).add;`,
  },
  {
    name: 'sm_beatings',
    category: 'Misc',
    subcategory: 'Texture',
    credit: 'Julian Rohrhuber and Renate Wieser',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/research_and_tools/SeminaireMusical.scd
// Author: Julian Rohrhuber and Renate Wieser
// Licence: GPL-3.0
SynthDef("sm_beatings", { arg freq=440, rate=1, amp=0.5;
	var u;
	amp = AmpComp.kr(freq) * amp;
	u = SinOsc.ar([0, rate] + freq).sum * 0.3;
	Out.ar(0,
		Pan2.ar(
			u * EnvGen.ar(Env.linen(0.01, max(Rand(0.3, 2),  3 / rate), 0.5, amp), doneAction:2),
			Rand(-0.5, 0.5)
		)
	)

}).add;`,
  },
  {
    name: 'sm_timbremix',
    category: 'Misc',
    subcategory: 'Texture',
    credit: 'Julian Rohrhuber and Renate Wieser',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/research_and_tools/SeminaireMusical.scd
// Author: Julian Rohrhuber and Renate Wieser
// Licence: GPL-3.0
SynthDef("sm_timbremix", { arg freq=440, amp=0.5;
	var n = 10, u;
	var ratios = ([1.0] ++ { ExpRand(1.0, 6.0) }.dup(n));
	freq = freq * ratios;
	amp = amp * (Rand(1.2, 1.6) ** ratios.neg);
	amp[0] = 1;
	amp = amp * 0.4 * AmpCompA.ir(freq);
	Out.ar(0,
		Pan2.ar(
			u = sum(
				SinOsc.ar(freq, 0, amp)
			) * EnvGen.ar(Env.perc(0.03, Rand(0.5, 3))),

			Rand(-0.5, 0.5)
		)
	);
	DetectSilence.ar(u, doneAction:2);

}).add;`,
  },
  {
    name: 'whoorgan',
    category: 'Organ',
    subcategory: 'Synth',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\whoorgan,{|out= 0 freq = 440 amp = 0.1 gate=1 cutoff=8000 rq=0.8 pan=(-0.1)|

	var osc, filter, env;
	var basefreq =  ((freq.cpsmidi)+[0,0.1]).midicps;

	//osc = Mix(Blip.ar(basefreq,16))*0.5;

  	osc = Mix.fill(10,{|i| SinOsc.ar(basefreq*(i+1),0.0,(0.25+(0.75*LFNoise0.kr(10.1+i,0.5,0.5)))/(1.0+(0.5*i)))})*0.2;

	filter =  BLowPass.ar(osc,2000+(amp*cutoff),rq);

	env = EnvGen.ar(Env.adsr(0.02,0.1,0.9,1.0),gate,doneAction:2);

	Out.ar(out,Pan2.ar(Mix(filter)*env*amp,pan));

}).add;`,
  },
  {
    name: 'tonewheeltwo',
    category: 'Organ',
    subcategory: 'Tonewheel',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\tonewheeltwo,{|out= 0 freq = 440 amp = 0.1 gate=1 lforate = 4.85 lfowidth= 0.1 cutoff= 5000 rq=0.25 pan = 0.0|

	var lfo, pulse, filter, env;

	lfo = LFTri.kr(lforate*[1,1.01],Rand(0,2.0)!2);

	pulse = Pulse.ar( (((freq*[1,3]).cpsmidi) + (lfo*lfowidth)).midicps,[0.5,0.51],[0.4,0.6]);

	env = EnvGen.ar(Env.adsr(0.0,0.0,1.0,0.1),gate,doneAction:2);

	filter = BLowPass4.ar(pulse,cutoff,rq);

	filter= BPeakEQ.ar(filter,500,1.0,3);

	Out.ar(out,Pan2.ar(Mix(filter)*env*amp,pan));

}).add;`,
  },
  {
    name: 'cresh',
    category: 'Pads',
    subcategory: 'Evolving',
    credit: 'Bjorn Westergard',
    tags: ['pitched'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/dronesoundsinteresting.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\cresh, {|freq = 440, s = 1, f = 1, dur, gate = 1|
var tone;
tone = VarSaw.ar(freq * [1,LFNoise2.ar(2).range(1,1.01)], width: LinLin.kr(freq,200,4000,0.5,0));
tone = tone * XLine.ar(s,f,dur) * 0.1 * SinOsc.ar(16/dur).range(0.8,1);
tone = tone * Linen.kr(gate, 0.001, 80, 0.001, doneAction:2);
Out.ar(0, tone);
}).add;`,
  },
  {
    name: 'dxkSawIter',
    category: 'Pads',
    subcategory: 'Evolving',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkPitched.scd
// Author: Derek Kwan
// Licence: GPL-3.0
//modified from jpdarago's synth with iteration in https://github.com/jpdarago/supercollider-sounds/
SynthDef(\\dxkSawIter, {|freq, gate = 1,att = 0.01, dec = 0.3, sus = 0.5, rel = 1,  out = 0, pan = 0, amp = 1|
	var temp,sum, env, n_saw = 10;
	sum = 0;
	env = EnvGen.ar(Env.adsr(att, dec, sus, rel), gate, doneAction: 2);
	n_saw.do{|count|
		temp = SinOsc.ar(freq
			* (count+1)
			* LFNoise1.kr({Rand(0.05, 0.2)}).range(0.98, 1.02)
		);
		sum = sum + temp;
	};
	sum = sum * n_saw.reciprocal;
	sum = Pan2.ar(sum*env*amp, pan);
	Out.ar(out, sum);
}).add;`,
  },
  {
    name: 'poly',
    category: 'Pads',
    subcategory: 'Warm',
    credit: 'jy (Spacelab exercise)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/pieces/spacelab.scd
// Author: jy (Spacelab exercise)
// Licence: GPL-3.0
SynthDef(\\poly, { | out=0 gate=1 freq |
		var aEnv, fEnv, osc1, osc2, flt;
		aEnv = EnvGen.kr(Env.asr(0.2, 1, 0.1), gate, doneAction: 2);
		fEnv = EnvGen.kr(Env.asr(7, 1, 0.2), levelScale: 12000);
		osc1 = Pulse.ar(freq * [1, 1.007], LFCub.kr(2, 0, 0.3, 0.5));
		osc2 = Pulse.ar(freq / 2, 0.3);
		flt = RLPF.ar(osc1 + osc2, fEnv, 0.9, aEnv);
		Out.ar(out, flt);
	}).add;`,
  },
  {
    name: 'pwmbling',
    category: 'Pads',
    subcategory: 'Warm',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\pwmbling,{|out= 0 freq = 440 amp = 0.1 gate=1 lforate = 4.85 lfowidth= 0.5 cutoff= 12000 rq=0.25 pan = 0.0|

	var lfo, pulse, filter, env;
	var basefreq =  ((freq.cpsmidi)+[0,12.12]).midicps;

	lfo = LFTri.kr(lforate*[1,1.01],Rand(0,2.0)!2);

	pulse = Pulse.ar(basefreq,lfo*lfowidth+0.5);

	env = EnvGen.ar(Env.adsr(0.0,1.0,0.2,1.5),gate,doneAction:2);

	filter = RLPF.ar(pulse,(cutoff*(env.squared))+100,rq);

	Out.ar(out,Pan2.ar(Mix(filter)*env*amp,pan));

}).add;`,
  },
  {
    name: 'dxkGong1',
    category: 'Percussion',
    subcategory: 'Metal',
    credit: 'Derek Kwan',
    tags: ['pitched'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkDrums.scd
// Author: Derek Kwan
// Licence: GPL-3.0
//fm-gong from http://varioussmallfires.blogspot.ca/2012/01/supercollider-gong.html
//but with some tweaks for panning, etc and matrixing variables
SynthDef(\\dxkGong1, {|t_trig = 1, freq = 100, amp = 1, dr = 1, out = 0, pan = 0|

	var modsig, modf = freq * [1.16, 3.14, 1.005];
	var idx = [[0.01, 0.3],[0.01,0.38], [0.01, 0.5]] * modf;
	var idxscaler = Array.fill(idx.size, {|i| idx[i][1] - idx[i][0]});
	var modenv = Array.newClear(modf.size);
	var ampenv, carsig, lfo, output;

	lfo = SinOsc.ar(3, 0, XLine.kr(freq*0.005, freq*0.05, dr));

	modenv[0] = EnvGen.kr(
		Env(levels: [0,1,1,0], times: [0.75*dr, 0.24*dr, 0.01*dr]), t_trig,
		doneAction: 2);

	modenv[1] = EnvGen.kr(
		Env(levels: [0,1,0], times: [0.02*dr, 0.98*dr]), t_trig,
		doneAction: 2);

	modenv[2] = EnvGen.kr(
		Env(levels: [ 0, 0.3, 1, 0.5, 0], times: [0.15 * dr, 0.15 *dr, 0.45*dr, 0.25*dr]), t_trig,
		doneAction: 2);

	// Exp curve...
	ampenv = EnvGen.kr(
		Env(levels: [ 0, 1, 0.001], times: [0.002, dr - 0.002], curve: \\exp), t_trig,
		doneAction: 2);

	modsig = Mix.new(SinOsc.ar(modf) * ((idx + idxscaler)*modenv));
	carsig = SinOsc.ar(freq + lfo + modsig)*modf.size.reciprocal;
	output = carsig * ampenv * amp;
	output = Pan2.ar(output, pan);
	Out.ar(out, output);

}).add;`,
  },
  {
    name: 'PMCrotale',
    category: 'Percussion',
    subcategory: 'Metal',
    credit: 'kenbrant1',
    tags: ['pitched', 'fm'],
    source: `// Source: https://github.com/kenbrant1/SynthDefs-for-Patterns/blob/master/all.scd
// Author: kenbrant1
// Licence: GPL-3.0
SynthDef("PMCrotale", {
arg freq = 261, tone = 3, art = 1, amp = 0.8, pan = 0;
var env, out, mod;

env = Env.perc(0, art);
mod = 5 + (1/IRand(2, 6));

out = PMOsc.ar(freq, mod*freq,
	pmindex: EnvGen.kr(env, timeScale: art, levelScale: tone),
	mul: EnvGen.kr(env, timeScale: art, levelScale: 0.3));

out = Pan2.ar(out, pan);

out = out * EnvGen.kr(env, timeScale: 1.3*art,
	levelScale: Rand(0.1, 0.5), doneAction:2);
Out.ar(0, out*amp); //Out.ar(bus, out);

}).add;`,
  },
  {
    name: 'dxkKalimba1',
    category: 'Percussion',
    subcategory: 'Tuned',
    credit: 'Derek Kwan',
    tags: ['pitched', 'noise', 'resonator'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkPitched.scd
// Author: Derek Kwan
// Licence: GPL-3.0
// snappizz's kalimbda
SynthDef(\\dxkKalimba1, {
    |out = 0, freq = 440, amp = 0.1, mix = 0.1, pan = 0|
    var snd, click;
    // Basic tone is a SinOsc
    snd = SinOsc.ar(freq) * EnvGen.ar(Env.perc(0.03, Rand(3.0, 4.0), 1, -7), doneAction: 2);
	snd = HPF.ar( LPF.ar(snd, 380), 120);
    // The "clicking" sounds are modeled with a bank of resonators excited by enveloped white noise
	click = DynKlank.ar(\`[
        // the resonant frequencies are randomized a little to add variation
        // there are two high resonant freqs and one quiet "bass" freq to give it some depth
        [240*ExpRand(0.97, 1.02), 2020*ExpRand(0.97, 1.02), 3151*ExpRand(0.97, 1.02)],
        [-9, 0, -5].dbamp,
        [0.8, 0.07, 0.08]
	], BPF.ar(PinkNoise.ar, 6500, 0.1) * EnvGen.ar(Env.perc(0.001, 0.01))) * 0.1;
	snd = (snd*mix) + (click*(1-mix));
	snd = Pan2.ar(snd*amp, pan);
    Out.ar(out, snd);
}).add;`,
  },
  {
    name: 'dxkUWoodBank',
    category: 'Percussion',
    subcategory: 'Tuned',
    credit: 'Derek Kwan',
    tags: ['pitched', 'resonator'],
    source: `// Source: https://github.com/derekxkwan/dxkSynthDefs/blob/master/dxkModal.scd
// Author: Derek Kwan
// Licence: GPL-3.0
//sounds good around freq = 1000 too!
SynthDef(\\dxkUWoodBank, {|t_trig = 1, freq = 100, pitchy = 0.75,  amp = 1, pan = 0, out = 0|
	var freqs = freq * [1, 2.572, 4.644, 6.984, 9.823, 12];
	var amps = [1, 1, 0.75, 0.75, 0.5, 0.1, 0.1] * freqs.size.reciprocal;
	var rings = [0.1, 0.01, 0.01, 0.05, 0.01, 0.01]*pitchy;
	var exciter = Trig.ar(t_trig, 64/SampleRate.ir);
	var output = Klank.ar(\`[freqs, amps, rings], exciter);
	output = Pan2.ar(output, pan);
	DetectSilence.ar(output, doneAction: 2);
	Out.ar(out, output);
}).add;`,
  },
  {
    name: 'mallet',
    category: 'Percussion',
    subcategory: 'Tuned',
    credit: 'Bjorn Westergard',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/bwestergard/supercollider-experiments/blob/master/synths/mallet_scaletrick.sc
// Author: Bjorn Westergard
// Licence: MIT
SynthDef(\\mallet,{arg out=0,freq=40,a=0.9,r=2;

         var sig= VarSaw.ar(freq*[3/2,1,1/2,2,1,3/2], width: LFNoise2.ar(1/3).exprange(0.5,0.1)) * 0.3;
	sig = Splay.ar(sig,0.8);
	//sig = RLPF.ar(sig, XLine.ar(0.1, 1, 0.001) * XLine.ar(4000,80,0.1));

Out.ar(out,sig*EnvGen.kr(Env.perc(a*4,r*2),gate:1,doneAction:2));
};
).add;`,
  },
  {
    name: 'marimba',
    category: 'Percussion',
    subcategory: 'Tuned',
    credit: 'nicolaariutti, edited by Ze Craum, via SynthDEFaults (Ze Craum)',
    tags: ['pitched', 'noise', 'resonator'],
    source: `// Source: https://sccode.org/1-5aD
// Author: nicolaariutti, edited by Ze Craum, via SynthDEFaults (Ze Craum)
// Licence: GPL-3.0
SynthDef(\\marimba, {
	|freq = 440, t60=0.5, pitchy=1, amp=0.25, gate=1, pan = 0|
	var sig, exciter;
	exciter = WhiteNoise.ar() * EnvGen.ar(Env.perc(0.001, 0.05), gate) * 0.25;
	sig = DynKlank.ar(
		\`[
			[1, 2, 2.803, 3.871, 5.074, 7.81, 10.948, 14.421],   // freqs
			[1, 0.044, 0.891, 0.0891, 0.794, 0.1, 0.281, 0.079], // amplitudes
			[1, 0.205, 1, 0.196, 0.339, 0.047, 0.058, 0.047]*t60     // ring times
		],
		exciter,
		freqscale: freq);
	DetectSilence.ar(sig, 0.001, 0.5, doneAction:2);
	Out.ar(0, Pan2.ar(sig, pan, amp));
//This is the same used for glockenspiel, xylophone, marimba and regular bell, what changes is only the ring time t60
//By nicolaariutti and edited by Zé Craum
//	http://sccode.org/1-5ay#c835
}).add;`,
  },
  {
    name: 'xilophone',
    category: 'Percussion',
    subcategory: 'Tuned',
    credit: 'nicolaariutti, edited by Ze Craum, via SynthDEFaults (Ze Craum)',
    tags: ['pitched', 'noise', 'resonator'],
    source: `// Source: https://sccode.org/1-5aD
// Author: nicolaariutti, edited by Ze Craum, via SynthDEFaults (Ze Craum)
// Licence: GPL-3.0
SynthDef(\\xilophone, {
	|freq = 440, t60=1, pitchy=1, amp=0.25, gate=1, pan = 0|
	var sig, exciter;
	exciter = WhiteNoise.ar() * EnvGen.ar(Env.perc(0.001, 0.05), gate) * 0.25;
	sig = DynKlank.ar(
		\`[
			[1, 2, 2.803, 3.871, 5.074, 7.81, 10.948, 14.421],   // freqs
			[1, 0.044, 0.891, 0.0891, 0.794, 0.1, 0.281, 0.079], // amplitudes
			[1, 0.205, 1, 0.196, 0.339, 0.047, 0.058, 0.047]*t60     // ring times
		],
		exciter,
		freqscale: freq);
	DetectSilence.ar(sig, 0.001, 0.5, doneAction:2);
	Out.ar(0, Pan2.ar(sig, pan, amp));
//This is the same used for glockenspiel, xylophone, marimba and regular bell, what changes is only the ring time t60
//By nicolaariutti and edited by Zé Craum
//	http://sccode.org/1-5ay#c835
}).add;`,
  },
  {
    name: 'plastickystrings',
    category: 'Strings',
    subcategory: 'Ensemble',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\plastickystrings,{|out= 0 freq = 440 amp = 0.1 gate=1 lforate = 5900 lfowidth= 0.01 cutoff= 12000 rq=0.5 pan=0.0|

	var lfo, saw, filter, env;

	lfo = LFTri.ar(lforate,Rand(0,2.0));

	saw = Saw.ar(freq*(1.0+(lfowidth*lfo)),0.5);

	//filter = BBandPass.ar(saw,freq,4);
	filter = BHiPass.ar(saw,freq,rq); 	//or using cutoff

	env = EnvGen.ar(Env.adsr(0.4,0.0,1.0,1.0),gate,doneAction:2);

	Out.ar(out,Pan2.ar(filter*env*amp,pan));

}).add;`,
  },
  {
    name: 'spookystrings',
    category: 'Strings',
    subcategory: 'Ensemble',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\spookystrings,{|out= 0 freq = 440 amp = 0.1 gate=1 cutoff=8000 rq=0.2 lfowidth=0.01 lforate=3.8 pan=0.0|

	var pulse, filter, env, lfo;

	lfo = LFTri.kr(lforate,Rand(0,2.0)!2);

	//LFO only on second oscillator
	pulse = Mix(Saw.ar(freq*[1,1.001]*[1.0,1.0+(lfowidth*lfo)]))*0.5;

	filter = BHiPass.ar(pulse,cutoff,rq);

	env = EnvGen.ar(Env.adsr(0.1,0.0,1.0,3),gate,doneAction:2);

	Out.ar(out,Pan2.ar(filter*env*amp,pan));

}).add;`,
  },
  {
    name: 'spookystrings2',
    category: 'Strings',
    subcategory: 'Ensemble',
    credit: 'Nick Collins, after Mitchell Sigman (Steal This Sound)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/demonstrations/stealthissound.scd
// Author: Nick Collins, after Mitchell Sigman (Steal This Sound)
// Licence: GPL-3.0
SynthDef(\\spookystrings2,{|out= 0 freq = 440 amp = 0.1 gate=1 cutoff=8000 rq=0.2 pan=0.0|

	var saw, pulse, filter, env, lfo, pulsewidthlfo;

	lfo = LFTri.kr([3.5,5],Rand(0,2.0)!2);

	pulsewidthlfo = SinOsc.kr(4.5);

	saw = Saw.ar(freq*(1.0+(0.052*lfo[0])));

	pulse = Pulse.ar(freq*(1.0+(0.072*lfo[1])),pulsewidthlfo*0.25+0.5);

	//combine, equal mix
	pulse = 0.5*(saw+pulse);

	//filter specification not the clearest, so just going for slow attack to brightness
	filter = BLowPass.ar(pulse,XLine.kr(678,cutoff,0.378),rq);

	env = EnvGen.ar(Env.adsr(0.1,0.0,1.0,3),gate,doneAction:2);

	Out.ar(out,Pan2.ar(filter*env*amp,pan));

}).add;`,
  },
  {
    name: 'string',
    category: 'Strings',
    subcategory: 'Ensemble',
    credit: 'jy (Spacelab exercise)',
    tags: ['pitched', 'subtractive'],
    source: `// Source: https://github.com/supercollider/supercollider/blob/develop/examples/pieces/spacelab.scd
// Author: jy (Spacelab exercise)
// Licence: GPL-3.0
SynthDef(\\string, { | out=0 gate=1 freq=1000 |
		var aEnv, osc, flt;
		aEnv = EnvGen.kr(Env.asr(0.2, 1, 0.5), gate, doneAction: 2);
		osc = Saw.ar([LFCub.kr(0.3, Rand(0, 1), freq * 0.003, freq), freq, LFCub.kr(0.7, Rand(0, 1), freq * 0.001, freq)]);
		flt = LPF.ar(osc, 1500, aEnv);
		Out.ar(out, flt);
	}).add;`,
  },
];
