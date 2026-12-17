// Port gate (owner 2026-12-17: "i need to be able to trust you doing full complete ports").
// Every module-view synth must show a drawn faceplate, never a knob grid: the Faceplate view
// renders a front-panel <svg> (ModulePanel: aria-label "... front panel"); icon SVGs do not count. The per-control inventory lives in
// thoughts/shared/research/<name>-parameter-audit-<date>.md (skill synth-port, step 0 and 9).
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { MODULE_VIEW_SYNTHS, setVibeView } from '../vibeView';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';

afterEach(() => { cleanup(); setVibeView('editor'); });

describe('module-view port gate', () => {
  for (const synthType of MODULE_VIEW_SYNTHS) {
    it(`${synthType}: the Faceplate view is a drawn panel (front-panel <svg>)`, () => {
      setVibeView('full');
      useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType } as InstrumentConfig] });
      const { container } = render(
        <HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={1} />,
      );
      expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
    });
  }
});
