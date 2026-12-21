/**
 * ArpeggiatorModule - MIDI Arpeggiator
 *
 * Generates arpeggiated note sequences from held notes.
 * Inspired by classic hardware and Max for Live arpeggiators.
 */

import type { ModuleDescriptor, ModuleInstance, ModulePort } from '../../../types/modular';
import { useTransportStore } from '../../../stores/useTransportStore';
import { startModularWorklet, type ModularWorklet } from '../modularWorklets';

/** Pattern in which all held keys sound together; in every other one a single note sounds at a time. */
export const ARP_CHORD = 6;
/** Step length in beats over the Rate knob: whole note to 32nd. */
const STEP_BEATS = [4, 2, 1, 0.5, 0.25, 0.125];
/** Seconds; the gate at Gate Length 0, long enough to start an envelope. */
const SHORTEST_GATE = 0.005;

export const ArpeggiatorDescriptor: ModuleDescriptor = {
  id: 'Arpeggiator',
  name: 'Arpeggiator',
  category: 'modulator',
  voiceMode: 'shared', // Arpeggiator operates on note collection
  color: '#10b981', // green

  ports: [
    { id: 'gate', name: 'Gate Out', direction: 'output', signal: 'gate' },
    { id: 'cv', name: 'CV Out', direction: 'output', signal: 'cv' },
    { id: 'clock', name: 'Clock In', direction: 'input', signal: 'trigger' },
  ],

  parameters: [
    { id: 'rate', name: 'Rate', min: 0, max: 1, default: 0.5 }, // Map to note divisions
    { id: 'pattern', name: 'Pattern', min: 0, max: 7, default: 0 }, // Up, Down, UpDown, Random, etc.
    { id: 'octaves', name: 'Octaves', min: 0, max: 1, default: 0 }, // 1-4 octaves
    { id: 'gateLength', name: 'Gate Length', min: 0, max: 1, default: 0.5, unit: '%' },
  ],

  create: (ctx: AudioContext): ModuleInstance => {
    const gateOut = ctx.createConstantSource();
    const cvOut = ctx.createConstantSource();
    const clockInput = ctx.createGain();

    // Initialize
    gateOut.offset.value = 0;
    cvOut.offset.value = 0;
    gateOut.start();
    cvOut.start();

    const ports = new Map<string, ModulePort>([
      ['gate', { id: 'gate', name: 'Gate Out', direction: 'output', signal: 'gate', node: gateOut }],
      ['cv', { id: 'cv', name: 'CV Out', direction: 'output', signal: 'cv', node: cvOut }],
      ['clock', { id: 'clock', name: 'Clock In', direction: 'input', signal: 'trigger', node: clockInput }],
    ]);

    // Arpeggiator state
    let heldNotes: number[] = []; // MIDI note numbers
    let lastKey = 0; // the key pressed last, which the oscillators play
    let currentNote: number | null = null; // the note of the current step
    let currentIndex = 0;
    let currentPattern = 0;
    let currentOctaves = 1;
    let currentRate = 0.5;
    let currentGateLength = 0.5;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let steppedAt = 0; // when the current step was due, in ms
    let clock: ModularWorklet | null = null;
    let clocked = false; // the Clock In cable makes the steps, not the timer
    let tickedAt = -Infinity; // context time of the last clock tick

    /** The notes of one round, each octave after the one below it. */
    function getNoteSequence(): number[] {
      const overOctaves = (notes: number[]): number[] =>
        Array.from({ length: currentOctaves }, (_, oct) => notes.map((n) => n + 12 * oct)).flat();
      const up = overOctaves([...heldNotes].sort((a, b) => a - b));
      const down = [...up].reverse();

      switch (currentPattern) {
        case 1: // Down
          return down;
        case 2: // Up-Down
          return [...up, ...down.slice(1, -1)];
        case 3: // Down-Up
          return [...down, ...up.slice(1, -1)];
        case 4: // Random
          return [up[Math.floor(Math.random() * up.length)]];
        case 5: // Order Played
          return overOctaves(heldNotes);
        case ARP_CHORD: // every voice plays its own key, so only the octave moves
          return overOctaves([lastKey]);
        default: // Up, Octave Up
          return up;
      }
    }

    /** Pitch output in V/Oct, relative to the key the oscillators already play. */
    function updateCv(at = ctx.currentTime) {
      const octaves = currentNote === null ? 0 : (currentNote - lastKey) / 12;
      if (at > ctx.currentTime) cvOut.offset.setValueAtTime(octaves, at);
      else cvOut.offset.value = octaves;
    }

    /** Length of a step in seconds at the tempo of this moment. */
    function stepSeconds(): number {
      const bpm = useTransportStore.getState().bpm ?? 120;
      return (60 / bpm) * STEP_BEATS[Math.floor(currentRate * (STEP_BEATS.length - 1))];
    }

    /** Play the next note; the gate is open for its part of `seconds`. */
    function step(seconds: number, at = ctx.currentTime) {
      const sequence = getNoteSequence();
      currentNote = sequence[currentIndex % sequence.length];
      currentIndex++;
      updateCv(at);
      gateOut.offset.cancelScheduledValues(at);
      gateOut.offset.setValueAtTime(1, at);
      // At full length the next step takes over an open gate, so the notes are tied.
      if (currentGateLength < 1) {
        gateOut.offset.setValueAtTime(0, at + Math.max(SHORTEST_GATE, seconds * currentGateLength));
      }
    }

    /** Plan the next step from the one before, so late timers do not add up. */
    function schedule() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const due = steppedAt + stepSeconds() * 1000;
        const now = performance.now();
        steppedAt = now - due > 100 ? now : due; // after a long stall go on from here, do not catch up
        step(stepSeconds());
        schedule();
      }, Math.max(0, steppedAt + stepSeconds() * 1000 - performance.now()));
    }

    function stopTimer() {
      if (timer) clearTimeout(timer);
      timer = null;
    }

    /** The first step sounds at the key press, which a song may plan a little ahead. */
    function start(at = ctx.currentTime) {
      const ahead = Math.max(0, at - ctx.currentTime);
      steppedAt = performance.now() + ahead * 1000;
      step(stepSeconds(), ctx.currentTime + ahead);
      schedule();
    }

    function stop(at = ctx.currentTime) {
      stopTimer();
      const time = Math.max(at, ctx.currentTime);
      gateOut.offset.cancelScheduledValues(time);
      gateOut.offset.setValueAtTime(0, time);
      currentIndex = 0;
      currentNote = null;
    }

    /** A tick of the Clock In cable: the step is as long as the time since the tick before. */
    function tick(time: number) {
      const sinceLast = time - tickedAt;
      tickedAt = time;
      if (clocked && heldNotes.length > 0) step(Number.isFinite(sinceLast) ? sinceLast : stepSeconds());
    }

    function setClockCabled(cabled: boolean) {
      if (cabled === !!clock) return;
      if (cabled) {
        clock = startModularWorklet(ctx, 'clock', [clockInput], {}, (node) => {
          node.port.onmessage = ({ data }: MessageEvent<number>) => tick(data);
          // It gives silence; the cables only make sure that the browser runs it.
          node.connect(gateOut.offset);
          node.connect(cvOut.offset);
          clocked = true;
          stopTimer();
        });
        return;
      }
      clock?.dispose();
      clock = null;
      clocked = false;
      tickedAt = -Infinity;
      if (heldNotes.length > 0 && !timer) start();
    }

    return {
      descriptorId: 'Arpeggiator',
      ports,

      setParam: (paramId: string, value: number) => {
        switch (paramId) {
          case 'rate':
            currentRate = value;
            if (timer) schedule(); // the step that is running gets the new length
            break;

          case 'pattern':
            currentPattern = Math.floor(value);
            currentIndex = 0; // Reset pattern position
            break;

          case 'octaves':
            currentOctaves = Math.floor(1 + value * 3); // 1-4 octaves
            break;

          case 'gateLength':
            currentGateLength = value;
            break;

          case 'cabled:clock':
            setClockCabled(value > 0);
            break;
        }
      },

      getParam: (paramId: string) => {
        switch (paramId) {
          case 'rate':
            return currentRate;
          case 'pattern':
            return currentPattern;
          case 'octaves':
            return (currentOctaves - 1) / 3;
          case 'gateLength':
            return currentGateLength;
          default:
            return 0;
        }
      },

      gateOn: (time: number, _velocity: number, note?: number) => {
        if (note === undefined) return;
        // When a note is held, add to arpeggiator
        if (!heldNotes.includes(note)) {
          heldNotes.push(note);
        }
        // The chord moves with the keys; any other pattern stays on the note of its step.
        if (currentPattern === ARP_CHORD && currentNote !== null) currentNote += note - lastKey;
        lastKey = note;
        updateCv(time);

        if (!timer && !clocked) start(time); // a clock cable gives the first step on its next tick
      },

      gateOff: (time: number, note?: number) => {
        heldNotes = note === undefined ? [] : heldNotes.filter((held) => held !== note);
        // When all notes released, stop arpeggiator
        if (heldNotes.length === 0) stop(time);
      },

      dispose: () => {
        stop();
        clock?.dispose();
        gateOut.stop();
        gateOut.disconnect();
        cvOut.stop();
        cvOut.disconnect();
        clockInput.disconnect();
      },
    };
  },
};
