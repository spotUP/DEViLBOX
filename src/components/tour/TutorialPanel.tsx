/**
 * TutorialPanel — side panel for a format tutorial (action-gated steps, Show Me).
 * Glue only: text and state come from useTourStore, logic is in TourEngine.
 */
import React from 'react';
import { useTourStore } from '@/stores/useTourStore';
import { getTourEngine } from '@/engine/tour/TourEngine';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { SpotlightOverlay } from './TourOverlay';
import { useEffectiveSchemeBindings } from '@hooks/useEffectiveSchemeBindings';
import { resolveKeyPlaceholders } from '@/engine/tour/tutorialKeys';

export const TutorialPanel: React.FC = () => {
  const tutorial = useTourStore((s) => s.tutorial);
  const open = useTourStore((s) => s.tutorialOpen);
  const index = useTourStore((s) => s.tutorialStep);
  const done = useTourStore((s) => s.tutorialDone);
  const context = useTourStore((s) => s.tutorialContext);
  // Key names in the text follow the effective key scheme (original tracker keys or the global scheme)
  const { bindings } = useEffectiveSchemeBindings(open);
  const keys = (text: string) => resolveKeyPlaceholders(text, bindings);

  const step = tutorial?.steps[index];
  if (!open || !tutorial || !step) return null;

  const engine = getTourEngine();
  const last = index === tutorial.steps.length - 1;
  // Context help (opened from a "?" button) never blocks.
  const blocked = !context && done === false;

  return (
    <>
    {/* Point at the control this step needs until the step is done. */}
    {step.spotlight.length > 0 && done !== true && <SpotlightOverlay selector={step.spotlight} dim={false} />}
    <aside
      aria-label={tutorial.title}
      className="fixed right-0 top-12 bottom-0 z-50 w-80 flex flex-col bg-dark-bgSecondary border-l border-dark-border text-text-primary font-mono text-[10px]"
      // Keep keyboard focus in the editor: the tutorial asks the user to type there.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="flex items-center gap-2 px-2 py-1 border-b border-dark-border">
        <span className="flex-1 truncate text-text-secondary uppercase">{tutorial.title}</span>
        <Button variant="ghost" size="sm" onClick={() => engine.closeTutorial()}>Close</Button>
      </div>

      <div className="px-2 py-1 border-b border-dark-border">
        <CustomSelect
          title="Chapter"
          value={String(step.chapter)}
          options={tutorial.chapters.map((c, i) => ({ value: String(i), label: c.title }))}
          onChange={(v) => engine.tutorialGoTo(tutorial.chapters[Number(v)].firstStep)}
        />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-2 py-2 flex flex-col gap-2">
        <div className="text-text-muted">Step {index + 1} of {tutorial.steps.length}</div>
        <div className="text-xs text-accent-primary">{step.title}</div>
        <p className="text-[11px] leading-relaxed text-text-primary">{keys(step.narration)}</p>
        {step.tips.length > 0 && (
          <ul className="flex flex-col gap-1 pl-3 list-disc text-text-secondary leading-relaxed">
            {step.tips.map((tip) => <li key={tip}>{keys(tip)}</li>)}
          </ul>
        )}
      </div>

      {step.goal && (
        <div
          role="status"
          className={`px-2 py-1 border-t border-dark-border ${done ? 'text-accent-success' : 'text-accent-warning'}`}
        >
          {keys(done ? `Done: ${step.goal}` : `To do: ${step.goal}`)}
        </div>
      )}

      <div className="flex items-center gap-2 px-2 py-2 border-t border-dark-border">
        <Button size="sm" disabled={index === 0} onClick={() => engine.tutorialBack()}>Back</Button>
        {step.hasShowMe && (
          <Button size="sm" disabled={done === true} onClick={() => { void engine.tutorialShowMe(); }}>Show Me</Button>
        )}
        <div className="flex-1" />
        <Button variant="primary" size="sm" disabled={blocked || last} onClick={() => engine.tutorialNext()}>Next</Button>
      </div>
    </aside>
    </>
  );
};
