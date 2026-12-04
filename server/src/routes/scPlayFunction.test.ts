import { describe, it, expect } from 'vitest';
import { toSynthDefExpression } from './sc';

describe('SuperCollider compile unit', () => {
  it('wraps a played function (sctweet form) as a SynthDef', () => {
    const unit = toSynthDefExpression('( play{SinOsc.ar(CuspL.ar(6).sin+1*333+333)!2/4})');
    expect(unit).toEqual({
      name: 'tweet',
      expression: '{SinOsc.ar(CuspL.ar(6).sin+1*333+333)!2/4}.asSynthDef(fadeTime: 0.02, name: \\tweet)',
    });
  });

  it('wraps {...}.play, braces inside strings and nested functions kept', () => {
    const unit = toSynthDefExpression('{ var a = { "}" }; SinOsc.ar(440) }.play;');
    expect(unit?.expression).toBe('{ var a = { "}" }; SinOsc.ar(440) }.asSynthDef(fadeTime: 0.02, name: \\tweet)');
  });

  it('keeps a real SynthDef as is and drops the chained call', () => {
    const unit = toSynthDefExpression('SynthDef(\\bass, { Out.ar(0, Saw.ar(55)) }).add;');
    expect(unit).toEqual({ name: 'bass', expression: 'SynthDef(\\bass, { Out.ar(0, Saw.ar(55)) })' });
  });

  it('refuses source with neither', () => {
    expect(toSynthDefExpression('1 + 1')).toBeNull();
    expect(toSynthDefExpression('{ SinOsc.ar(440) }')).toBeNull();
  });
});
