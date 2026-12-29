/**
 * Knob - Unified rotary knob control with click-drag interaction
 * Supports automation, bipolar mode, logarithmic scaling, touch input, and more
 */

import React, { useRef, useCallback, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { KnobFaceContext, useKnobFace } from './knobFace';
import { KnobChooserContext } from './knobChoice';
import { HiddenKnobChangeContext } from './knobHidden';
import { PIXEL_KNOB_SIZE, installPixelKnobStrips, pixelKnobFrame } from './pixelKnobFrames';
import { resolveControlTone, type ControlTone } from '@components/ui/controlColor';
import { createPortal } from 'react-dom';
import { haptics } from '@/utils/haptics';
import { routedParamValue, subscribeToParamLiveValue, takeKnobInHand } from '@/midi/performance/parameterRouter';
import { wakeMaster } from '@engine/audio/masterIdle';
import { knobKeyStep, roundKnobKeyValue } from './knobKeyStep';
import { CONTROL_KEYS_ATTR } from '@/lib/keyboard/isTextEntryTarget';
import { linearToLog, logToLinear } from './knobCurve';

interface KnobProps {
  // Core (both versions)
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  label?: string;
  unit?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  color?: string;
  /**
   * The control's colour, by NAME.
   *
   * Prefer this over `color`. A name follows the theme; a hex does not, and
   * 1,822 call sites passing raw hex is why these controls stopped matching
   * the rest of DEViLBOX. `tone` wins when both are given.
   */
  tone?: ControlTone;
  title?: string; // Tooltip text on hover
  disabled?: boolean; // Disable interaction and dim appearance
  hideValue?: boolean; // Hide the static value label below the knob

  // From controls/Knob (TB303 automation)
  logarithmic?: boolean;
  displayValue?: number;
  isActive?: boolean;
  defaultValue?: number;

  // From ui/Knob (instrument editing)
  bipolar?: boolean;
  formatValue?: (value: number) => string;
  step?: number;

  /** Optional live-value subscription. When provided, the knob skips React
   *  re-renders from `value` changes and updates the SVG indicator + arc
   *  directly via refs on each subscriber tick. The callback receives a
   *  normalized 0-1 value. Use for high-rate external drivers (MIDI, OSC). */
  imperativeSubscribe?: (cb: (norm01: number) => void) => () => void;

  /** Shorthand for the imperative fast path: pass a param key registered
   *  with the parameterRouter (e.g. 'cutoff', 'dj.deckA.eqHi', 'siren.osc.frequency')
   *  and the knob auto-subscribes via subscribeToParamLiveValue. */
  paramKey?: string;

  /** Lane name for the macro and modulator choice, for a knob without a `paramKey`. */
  modulationLane?: string;
}

/** The second click of a double-click on a knob just chosen: it must not reset the knob to its default. */
const CHOICE_DOUBLE_CLICK_MS = 600;

/** Normalized 0-1 position of a knob's props: the same law the render draws. */
const propsNorm = (p: Pick<KnobProps, 'value' | 'displayValue' | 'min' | 'max' | 'logarithmic'>): number => {
  const v = p.displayValue ?? (p.value == null || isNaN(p.value) ? p.min : p.value);
  const c = Math.max(p.min, Math.min(p.max, v));
  return p.logarithmic ? logToLinear(c, p.min, p.max) : (c - p.min) / (p.max - p.min);
};

/** Fast-path knobs (paramKey / imperativeSubscribe): the position last drawn, the last
 *  `value` prop seen, and renders whose new prop must be drawn. The memo skips a `value` prop
 *  unless it changed AND differs from what is drawn, so a value set elsewhere (preset, undo,
 *  song load) still moves the knob, while a resting value under a live move does not.
 *  Keyed per instance by its last rendered props object (the memo's `prevProps` stays that
 *  object across skipped renders), never by paramKey: two knobs on one key (tracker knob
 *  panel + instrument editor) must each draw a value set elsewhere. */
const fastPathShown = new WeakMap<object, number>();
const fastPathLastValue = new WeakMap<object, number>();
const fastPathNews = new WeakSet<object>();
/** Half a byte step: a store that quantizes the live value (SID 303 names hold bytes) is not news. */
const SHOWN_EPSILON = 0.003;

// PERFORMANCE: Memoize Knob to prevent re-renders (30+ instances on TB-303 panel)
export const Knob: React.FC<KnobProps> = React.memo((props: KnobProps) => {
  const {
  min,
  max,
  label,
  title,
  unit = '',
  onChange,
  logarithmic = false,
  defaultValue,
  size = 'md',
  color: colorProp,
  tone,
  displayValue,
  isActive = false,
  bipolar = false,
  formatValue: customFormatValue,
  step,
  disabled = false,
  hideValue = false,
  imperativeSubscribe,
  paramKey,
  modulationLane,
  } = props;
  // Guard against undefined/NaN value prop (can happen if synth params aren't loaded yet)
  const value = (props.value == null || isNaN(props.value)) ? (min ?? 0) : props.value;
  // The props object the memo will compare against next: this instance's fast-path key.
  const propsRef = useRef(props);
  propsRef.current = props;

  const knobRef = useRef<HTMLDivElement>(null);
  // Optional drawn face of the active look (see knobFace.ts); null in the normal app. A panel may set its own through
  // the context; without one every Knob takes the registered face, so a look reaches all editors, the dub deck and the mixer.
  const registeredFace = useKnobFace();
  const Face = useContext(KnobFaceContext) ?? registeredFace;
  const faceRef = useRef<((norm: number) => void) | null>(null);

  // A panel asks for a knob (see knobChoice.ts): marked and clickable when it can be the answer, else as always.
  const chooser = useContext(KnobChooserContext);
  // A page that shows this value itself (knobHidden.ts): this knob draws nothing. Null in normal use.
  const hiddenChange = useContext(HiddenKnobChangeContext);
  const choiceKey = modulationLane ?? paramKey;
  const choice = chooser && choiceKey && !disabled ? chooser.find(choiceKey) : null;
  const choose = choice?.choose ?? null;
  const chosenAt = useRef(-Infinity);
  const onPage = chooser?.onPage;
  const choiceParameter = choice?.parameter;
  useLayoutEffect(() => (onPage && choiceParameter ? onPage(choiceParameter) : undefined), [onPage, choiceParameter]);
  const takeChoice = choose ? () => { chosenAt.current = performance.now(); choose(); } : undefined;
  const indicatorRef = useRef<SVGLineElement>(null);
  const arcRef = useRef<SVGPathElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showNumericInput, setShowNumericInput] = useState(false);
  const [showPresetMenu, setShowPresetMenu] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ x: 0, y: 0 });
  const dragStartY = useRef(0);
  const dragStartX = useRef(0);
  const dragStartValue = useRef(0);
  const dragDirection = useRef<'vertical' | 'horizontal' | null>(null);
  const lastTapTime = useRef(0);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingValueRef = useRef<number | null>(null);
  /* Imperative DOM update function — shared by the paramKey/imperativeSubscribe
   * subscription AND by mouse/touch drag. When a fast path (paramKey) is
   * active, React re-renders from value prop changes are memoed away, so the
   * drag handler must push the visual update directly via this ref. */
  const updateDomRef = useRef<((norm01: number, value?: number) => void) | null>(null);
  // The readout and drag tooltip are written by the same imperative writer as
  // the indicator: on the fast path the memo skips `value`, so a rendered
  // readout would stay at the value the knob mounted with.
  const valueTextRef = useRef<HTMLDivElement>(null);
  const tooltipTextRef = useRef<HTMLDivElement>(null);
  // Stable refs for values needed during drag (avoids stale closures).
  // Synced during render (not useEffect) to eliminate the timing gap between
  // paint and effect — a useEffect leaves refs stale for one frame, which
  // causes intermittent "stuck knob" failures when RAF callbacks fire in
  // the gap between render-commit and effect-execution.
  const onChangeRef = useRef(onChange);
  const minRef = useRef(min);
  const maxRef = useRef(max);
  const logarithmicRef = useRef(logarithmic);
  const stepRef = useRef(step);
  onChangeRef.current = onChange;
  minRef.current = min;
  maxRef.current = max;
  logarithmicRef.current = logarithmic;
  stepRef.current = step;

  const resolvedColor = resolveControlTone(tone, colorProp, 'var(--color-accent)');
  const color = resolvedColor;

  // Flat body from the theme tokens: no gradient, no glow in any state.
  const bgTrackColor = 'var(--color-bg-active)';
  const knobStrokeColor = 'var(--color-border-light)';

  // Size configurations
  const sizes = {
    xs: { knob: 32, fontSize: 9, stroke: 2 },
    sm: { knob: 40, fontSize: 10, stroke: 3 },
    md: { knob: 56, fontSize: 11, stroke: 4 },
    lg: { knob: 72, fontSize: 12, stroke: 5 },
  };
  const { knob: knobSize, fontSize, stroke } = sizes[size];

  // Calculate normalized display value (0-1) - uses displayValue if provided
  const getDisplayNormalized = useCallback(() => {
    const displayVal = displayValue !== undefined ? displayValue : value;
    const clampedVal = Math.max(min, Math.min(max, displayVal));
    if (logarithmic) {
      return logToLinear(clampedVal, min, max);
    }
    return (clampedVal - min) / (max - min);
  }, [displayValue, value, min, max, logarithmic]);

  /** The position the knob is drawn at right now: the render value, or the
   *  last live/imperative update since. A drag starts from here. */
  const shownNormRef = useRef(0);
  // Only a NEW render value moves it, so a re-render with the same props
  // cannot pull it back from a live value a move is holding.
  const renderedNormRef = useRef<number | null>(null);
  const renderNorm = getDisplayNormalized();
  const fastKey = paramKey ?? imperativeSubscribe;
  if (renderNorm !== renderedNormRef.current) {
    renderedNormRef.current = renderNorm;
    shownNormRef.current = renderNorm;
  }
  // Carried to each new props object, so a live position survives a re-render for another prop.
  if (fastKey != null) fastPathShown.set(props, shownNormRef.current);
  // A value set elsewhere can equal the last rendered one (the same preset after a drag): React
  // sees nothing to write, so the imperative writer draws it.
  const valueNews = fastKey != null && fastPathNews.delete(props);
  useLayoutEffect(() => {
    if (valueNews) updateDomRef.current?.(renderNorm, displayValue ?? value);
  });

  // Calculate rotation angle (-135 to +135 degrees) - uses display value for visual
  // Guard against NaN to prevent SVG rendering errors
  const displayNorm = getDisplayNormalized();
  const rotation = isNaN(displayNorm) || !isFinite(displayNorm) ? -135 : displayNorm * 270 - 135;

  // Default value formatting
  const defaultFormatValue = (val: number): string => {
    if (isNaN(val) || val === undefined || val === null) {
      return '0';
    }
    if (val >= 1000) {
      return `${(val / 1000).toFixed(1)}k`;
    }
    if (val < 10) {
      return val.toFixed(1);
    }
    return Math.round(val).toString();
  };

  // Use custom format function if provided, otherwise default
  const formatValueDisplay = customFormatValue || defaultFormatValue;
  const formatRef = useRef(formatValueDisplay);
  const unitRef = useRef(unit);
  formatRef.current = formatValueDisplay;
  unitRef.current = unit;
  const shownText = `${formatValueDisplay(displayValue !== undefined ? displayValue : value)}${unit}`;

  /** Every value the knob itself sets: shown at once (the memo may skip the
   *  re-render the store write causes), then handed to the owner. */
  const setValue = useCallback((v: number) => {
    const lo = minRef.current;
    const hi = maxRef.current;
    const c = Math.max(lo, Math.min(hi, v));
    updateDomRef.current?.(logarithmicRef.current ? logToLinear(c, lo, hi) : (c - lo) / (hi - lo), v);
    onChangeRef.current(v);
  }, []);

  // For bipolar mode
  const centerAngle = bipolar ? 0 : -135;
  const valueAngle = rotation;

  // SVG arc calculations
  const radius = (knobSize - stroke * 2) / 2;
  const center = knobSize / 2;
  // Whole screen pixels per painted pixel, so the filmstrip stays crisp.
  const pixelScale = Math.floor(knobSize / PIXEL_KNOB_SIZE);

  const polarToCartesian = (angle: number) => {
    // Guard against NaN to prevent SVG rendering errors
    const safeAngle = isNaN(angle) || !isFinite(angle) ? -135 : angle;
    const rad = ((safeAngle - 90) * Math.PI) / 180;
    return {
      x: center + radius * Math.cos(rad),
      y: center + radius * Math.sin(rad),
    };
  };

  const describeArc = (start: number, end: number) => {
    const startPoint = polarToCartesian(start);
    const endPoint = polarToCartesian(end);
    const largeArcFlag = Math.abs(end - start) > 180 ? 1 : 0;
    const sweepFlag = end > start ? 1 : 0;
    return `M ${startPoint.x} ${startPoint.y} A ${radius} ${radius} 0 ${largeArcFlag} ${sweepFlag} ${endPoint.x} ${endPoint.y}`;
  };

  // Clear long-press timer
  const clearLongPressTimer = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }, []);

  // Handle double-tap for numeric input (coarse pointer)
  const handleTap = useCallback(() => {
    if (disabled) return;
    const now = Date.now();
    const timeSinceLastTap = now - lastTapTime.current;

    if (timeSinceLastTap < 300) {
      // Double-tap detected
      clearLongPressTimer();
      haptics.medium();
      setShowNumericInput(true);
      lastTapTime.current = 0; // Reset to prevent triple-tap
    } else {
      lastTapTime.current = now;
    }
  }, [disabled, clearLongPressTimer]);

  // Handle long-press for preset menu (coarse pointer)
  const handleLongPressStart = useCallback(() => {
    if (disabled) return;
    const rect = knobRef.current?.getBoundingClientRect();
    if (rect) {
      setMenuPosition({ x: rect.left + rect.width / 2, y: rect.top });
    }

    longPressTimer.current = setTimeout(() => {
      haptics.heavy();
      setShowPresetMenu(true);
    }, 500);
  }, [disabled]);

  // Handle preset menu selection
  const handlePresetSelect = useCallback((preset: number) => {
    haptics.success();
    setValue(preset);
    setShowPresetMenu(false);
  }, [setValue]);

  // Handle numeric input submission
  const handleNumericSubmit = useCallback((value: number) => {
    const clampedValue = Math.max(min, Math.min(max, value));
    haptics.success();
    setValue(clampedValue);
    setShowNumericInput(false);
  }, [min, max, setValue]);

  /**
   * One drag path for a mouse, a finger and a pen.
   *
   * This was `onMouseDown` + `onTouchStart` with window-level
   * `mousemove`/`touchmove` listeners, which made a drag that leaves the
   * knob's bounds behave differently on the two input types and left nothing
   * listening for `pointercancel` — a knob whose pointer the browser stole
   * stayed latched. `Fader.tsx` is the reference shape and this now matches
   * it: element-level pointer handlers, `setPointerCapture` so the drag
   * follows the finger anywhere, `touchAction: 'none'` so the page does not
   * scroll underneath it, and `onPointerCancel` ending the drag.
   *
   * `docs/CONTROL_PATTERNS.md` is unchanged by this: every value read during
   * the drag still comes from a ref (`onChangeRef`, `minRef`, `maxRef`,
   * `logarithmicRef`, `stepRef`), the store write is still rAF-batched
   * through `pendingValueRef`, and the visual update still goes through
   * `updateDomRef` so a `paramKey` fast-path knob rotates while it plays.
   */
  const activePointerRef = useRef<number | null>(null);

  /** Gives the parameter back to the song: set while a pointer holds a knob with a `paramKey`. */
  const letGoRef = useRef<(() => void) | null>(null);
  const letGo = useCallback(() => {
    letGoRef.current?.();
    letGoRef.current = null;
  }, []);
  useEffect(() => letGo, [letGo]);

  const endDrag = useCallback(() => {
    clearLongPressTimer();
    activePointerRef.current = null;
    setIsDragging(false);
    const ownerDoc = knobRef.current?.ownerDocument ?? document;
    ownerDoc.body.style.cursor = '';
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    // Flush whatever the last frame had not yet written, so the value the
    // hand left is the value the store holds.
    if (pendingValueRef.current !== null) {
      onChangeRef.current(pendingValueRef.current);
      pendingValueRef.current = null;
    }
    letGo();
  }, [clearLongPressTimer, letGo]);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if (disabled) return;
    wakeMaster(); // a knob grabbed in a silent app: the master is in before the first value lands
    if (activePointerRef.current !== null) return; // second finger: ignore
    e.preventDefault();

    // A coarse pointer gets the two gestures a mouse does not need:
    // double-tap for numeric entry, long-press for the preset menu.
    if (e.pointerType !== 'mouse') {
      handleTap();
      handleLongPressStart();
    }

    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* jsdom/happy-dom and very old browsers have no pointer capture */
    }
    activePointerRef.current = e.pointerId;
    letGo(); // a second finger on the same knob
    if (paramKey) letGoRef.current = takeKnobInHand(paramKey);

    setIsDragging(true);
    dragStartY.current = e.clientY;
    dragStartX.current = e.clientX;
    // From where the knob is DRAWN, not from the `value` prop: a move holding
    // the parameter (Liquid holds Sweep Amount while the store keeps 0)
    // shows its live value, and starting from the prop jumped the knob to the
    // stored value under the hand - "always starts from zero when i pull it
    // up" (owner, 2026-10-02).
    dragStartValue.current = shownNormRef.current;
    dragDirection.current = null; // Reset - will be determined on first move
    const ownerDoc = knobRef.current?.ownerDocument ?? document;
    ownerDoc.body.style.cursor = 'ns-resize';
  }, [disabled, handleTap, handleLongPressStart, paramKey, letGo]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (activePointerRef.current !== e.pointerId) return;
    e.preventDefault();

    // Clear long-press timer on movement
    clearLongPressTimer();

    const deltaY = dragStartY.current - e.clientY;
    const deltaX = e.clientX - dragStartX.current;

    // Lock to first significant direction to prevent jumps when changing direction
    if (dragDirection.current === null) {
      const threshold = 5; // pixels before locking direction
      if (Math.abs(deltaY) >= threshold || Math.abs(deltaX) >= threshold) {
        dragDirection.current = Math.abs(deltaX) > Math.abs(deltaY) ? 'horizontal' : 'vertical';
      } else {
        return; // Don't update until direction is locked
      }
    }

    const delta = dragDirection.current === 'horizontal' ? deltaX : deltaY;

    const sensitivity = 150;
    const deltaNorm = delta / sensitivity;
    const newNorm = Math.max(0, Math.min(1, dragStartValue.current + deltaNorm));

    let newValue: number;
    if (logarithmicRef.current) {
      newValue = linearToLog(newNorm, minRef.current, maxRef.current);
    } else {
      newValue = minRef.current + newNorm * (maxRef.current - minRef.current);
    }

    const currentStep = stepRef.current;
    if (currentStep !== undefined && currentStep > 0) {
      newValue = Math.round(newValue / currentStep) * currentStep;
    } else {
      newValue = Math.round(newValue * 100) / 100;
    }

    pendingValueRef.current = newValue;
    // When a fast-path subscription is active (paramKey/imperativeSubscribe),
    // React re-renders from `value` prop changes are memoed away. The drag
    // must push the visual update through the same imperative DOM writer the
    // subscription uses — otherwise the knob rotates audibly (audio tracks
    // the store) but the SVG indicator sits still.
    updateDomRef.current?.(newNorm, newValue);
    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(() => {
        if (pendingValueRef.current !== null) {
          onChangeRef.current(pendingValueRef.current);
          pendingValueRef.current = null;
        }
        rafRef.current = null;
      });
    }
  }, [clearLongPressTimer]);

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    if (activePointerRef.current !== e.pointerId) return;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    endDrag();
  }, [endDrag]);

  /**
   * A pointer can be taken away without ever sending `pointerup` — the browser
   * steals it for a system gesture, or the captured element is re-created by a
   * render. `lostpointercapture` is the only event that always arrives, so it
   * ends the drag too. Without it the "one pointer at a time" guard below
   * latches and the control is dead until remount — "the sliders stopped
   * working after some pulls" (2026-09-22).
   */
  const handleLostPointerCapture = useCallback((e: React.PointerEvent) => {
    if (activePointerRef.current !== e.pointerId) return;
    endDrag();
  }, [endDrag]);

  // Handle double-click to reset
  const handleDoubleClick = useCallback(() => {
    if (disabled || performance.now() - chosenAt.current < CHOICE_DOUBLE_CLICK_MS) return;
    if (defaultValue !== undefined) {
      setValue(defaultValue);
    } else if (bipolar) {
      // Reset to center for bipolar
      setValue((max + min) / 2);
    } else {
      // Reset to min for unipolar
      setValue(min);
    }
  }, [defaultValue, bipolar, min, max, setValue, disabled]);

  // Handle right-click to reset
  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault(); // Prevent default context menu
    if (disabled) return;
    if (defaultValue !== undefined) {
      setValue(defaultValue);
    } else if (bipolar) {
      // Reset to center for bipolar
      setValue((max + min) / 2);
    } else {
      // Reset to min for unipolar
      setValue(min);
    }
  }, [defaultValue, bipolar, min, max, setValue, disabled]);

  // Handle keyboard navigation for accessibility
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    // From where the knob is DRAWN, not the `value` prop: a fast-path knob's memo
    // skips the re-render each press causes, so the prop stays stale and every
    // press after the first landed on the same value.
    const norm = shownNormRef.current;
    const value = logarithmicRef.current ? linearToLog(norm, min, max) : min + norm * (max - min);
    let newValue = value;
    const stepSize = knobKeyStep(min, max, step);
    const largeStep = stepSize * 10;

    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        e.preventDefault();
        newValue = Math.min(max, value + (e.shiftKey ? largeStep : stepSize));
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        e.preventDefault();
        newValue = Math.max(min, value - (e.shiftKey ? largeStep : stepSize));
        break;
      case 'Home':
        e.preventDefault();
        newValue = min;
        break;
      case 'End':
        e.preventDefault();
        newValue = max;
        break;
      case 'PageUp':
        e.preventDefault();
        newValue = Math.min(max, value + largeStep);
        break;
      case 'PageDown':
        e.preventDefault();
        newValue = Math.max(min, value - largeStep);
        break;
      default:
        return;
    }

    // Round to reasonable precision or apply step
    newValue = roundKnobKeyValue(newValue, min, max, step);

    setValue(newValue);
  }, [min, max, step, setValue]);

  // Cleanup any pending RAF and timers on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
      }
      clearLongPressTimer();
    };
  }, [clearLongPressTimer]);

  // Indicator line position
  const indicatorEnd = polarToCartesian(rotation);
  const indicatorStart = {
    x: center + (radius - 8) * Math.cos(((rotation - 90) * Math.PI) / 180),
    y: center + (radius - 8) * Math.sin(((rotation - 90) * Math.PI) / 180),
  };

  // Imperative DOM updates — bypass React render for high-rate driver callbacks
  // (MIDI/OSC) AND for mouse/touch drag when the memo is blocking value re-renders.
  // Writes x1/y1/x2/y2 on the indicator line and `d` on the arc directly.
  useEffect(() => {
    const update = (norm01: number, value?: number) => {
      const safe = Math.max(0, Math.min(1, isNaN(norm01) ? 0 : norm01));
      faceRef.current?.(safe);
      shownNormRef.current = safe;
      if (fastKey != null) fastPathShown.set(propsRef.current, safe);
      const lo = minRef.current;
      const hi = maxRef.current;
      const v = value ?? (logarithmicRef.current ? linearToLog(safe, lo, hi) : lo + safe * (hi - lo));
      const text = `${formatRef.current(v)}${unitRef.current}`;
      if (valueTextRef.current) valueTextRef.current.textContent = text;
      if (tooltipTextRef.current) tooltipTextRef.current.textContent = text;
      knobRef.current?.setAttribute('aria-valuetext', text);
      // Bevel looks: step the painted filmstrip (card-look.css reads --knob-frame).
      knobRef.current?.style.setProperty('--knob-frame', String(pixelKnobFrame(safe)));
      const rot = safe * 270 - 135;
      const rad = ((rot - 90) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const innerR = radius - 8;
      const line = indicatorRef.current;
      if (line) {
        line.setAttribute('x1', String(center + innerR * cos));
        line.setAttribute('y1', String(center + innerR * sin));
        line.setAttribute('x2', String(center + radius * cos));
        line.setAttribute('y2', String(center + radius * sin));
      }
      const arc = arcRef.current;
      if (arc) {
        // Match the render-time arc logic: bipolar from center, unipolar from -135.
        const start = bipolar ? (safe >= 0.5 ? 0 : rot) : -135;
        const end   = bipolar ? (safe >= 0.5 ? rot : 0) : rot;
        const sp = polarToCartesian(start);
        const ep = polarToCartesian(end);
        const large = Math.abs(end - start) > 180 ? 1 : 0;
        const sweep = end > start ? 1 : 0;
        arc.setAttribute('d', `M ${sp.x} ${sp.y} A ${radius} ${radius} 0 ${large} ${sweep} ${ep.x} ${ep.y}`);
      }
    };
    updateDomRef.current = update;
    if (knobRef.current) installPixelKnobStrips(knobRef.current.ownerDocument);

    let subscribe = imperativeSubscribe;
    if (!subscribe && paramKey) {
      const key = paramKey;
      // The router sends its own 0-1 input. On a logarithmic knob that is not the knob position,
      // so show the value the route writes, at its place on the knob.
      subscribe = (cb) => subscribeToParamLiveValue(key, (n) => {
        if (activePointerRef.current !== null) return; // the hand on the knob wins
        const v = logarithmicRef.current ? routedParamValue(key, n) : undefined;
        if (v === undefined) return cb(n);
        const shown = Math.max(minRef.current, Math.min(maxRef.current, v));
        update(logToLinear(shown, minRef.current, maxRef.current), shown);
      });
    }
    if (!subscribe) return;
    const off = subscribe(update);
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imperativeSubscribe, paramKey, radius, center, bipolar]);

  if (hiddenChange !== null && hiddenChange === onChange) return null;

  return (
    <>
    <div
      className={`knob-container ${choose ? 'rounded bg-dark-bgActive outline outline-2 outline-accent-primary' : ''}`}
      data-param={paramKey}
      data-choosable={choose ? true : undefined}
      onClick={takeChoice}
      data-disabled={disabled || undefined}
      style={{
        // The box holds its own label: a fixed width let long labels ("Fill Frequency") spill onto the neighbour knob.
        width: 'max-content',
        minWidth: knobSize + 20,
        opacity: disabled ? 0.4 : 1,
        pointerEvents: disabled ? 'none' : 'auto',
        touchAction: 'none', // CRITICAL: Prevents scroll on mobile
        cursor: choose ? 'pointer' : undefined,
      }}
      title={choose ? choice?.label : title}
    >
      {/* Label */}
      {label && (
        <div
          className="knob-label"
          style={{ fontSize: fontSize - 1 }}
        >
          {label}
        </div>
      )}

      {/* Knob */}
      <div
        ref={knobRef}
        className={`knob-body ${isDragging ? 'cursor-grabbing' : ''}`}
        style={{
          width: knobSize,
          height: knobSize,
          touchAction: 'none', // CRITICAL: Prevents scroll on mobile
          cursor: choose ? 'pointer' : undefined,
          '--knob-frame': pixelKnobFrame(displayNorm),
          '--knob-px': `${pixelScale}px`,
          '--knob-pointer': color,
        } as React.CSSProperties}
        onPointerDown={choose ? undefined : handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onLostPointerCapture={handleLostPointerCapture}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
        onKeyDown={(e) => {
          if (!takeChoice || (e.key !== 'Enter' && e.key !== ' ')) return handleKeyDown(e);
          e.preventDefault();
          e.stopPropagation();
          takeChoice();
        }}
        {...{ [CONTROL_KEYS_ATTR]: '' }}
        role="slider"
        aria-label={(choose && choice?.label) || `${label || 'Knob'}${unit ? ` (${unit})` : ''}`}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Math.round(value * 10) / 10}
        aria-valuetext={shownText}
        tabIndex={0}
      >
        <svg width={knobSize} height={knobSize} viewBox={`0 0 ${knobSize} ${knobSize}`}>
          {/* Background track */}
          <path
            d={describeArc(-135, 135)}
            fill="none"
            stroke={bgTrackColor}
            strokeWidth={stroke}
            strokeLinecap="butt"
          />

          {/* Value arc */}
          {bipolar ? (
            // Bipolar: draw from center to value
            (displayNorm !== 0.5 || fastKey) && (
              <path
                ref={arcRef}
                d={describeArc(
                  displayNorm > 0.5 ? centerAngle : valueAngle,
                  displayNorm > 0.5 ? valueAngle : centerAngle
                )}
                fill="none"
                stroke={color}
                strokeWidth={stroke}
                strokeLinecap="butt"
              />
            )
          ) : (
            // Unipolar: draw from start to value
            <path
              ref={arcRef}
              d={describeArc(-135, rotation)}
              fill="none"
              stroke={color}
              strokeWidth={stroke}
              strokeLinecap="butt"
            />
          )}

          {/* Knob body */}
          <circle
            cx={center}
            cy={center}
            r={radius - stroke - 4}
            fill="var(--color-bg-tertiary)"
            stroke={knobStrokeColor}
            strokeWidth="1"
          />

          {/* Indicator line */}
          <line
            ref={indicatorRef}
            x1={indicatorStart.x}
            y1={indicatorStart.y}
            x2={indicatorEnd.x}
            y2={indicatorEnd.y}
            stroke="var(--color-text)"
            strokeWidth="2"
            strokeLinecap="butt"
            style={{
              willChange: 'transform',
            }}
          />

        </svg>
        {/* Painted filmstrip, shown in place of the SVG by the bevel looks (card-look.css):
            one layer per palette ink, each a mask of the strip filled with its token colour. */}
        <span
          className="knob-pixel"
          aria-hidden="true"
          style={{
            width: pixelScale * PIXEL_KNOB_SIZE,
            height: pixelScale * PIXEL_KNOB_SIZE,
            left: Math.floor((knobSize - pixelScale * PIXEL_KNOB_SIZE) / 2),
            top: Math.floor((knobSize - pixelScale * PIXEL_KNOB_SIZE) / 2),
          }}
        >
          <i /><i /><i /><i />
        </span>
        {Face && <Face px={knobSize} norm={Number.isFinite(displayNorm) ? Math.max(0, Math.min(1, displayNorm)) : 0} writer={faceRef} />}
      </div>

      {/* Value display */}
      {!hideValue && (
        <div
          ref={valueTextRef}
          className="knob-value"
          style={{
            fontSize,
            color: isActive ? color : undefined,
          }}
        >
          {shownText}
        </div>
      )}
    </div>

    {/* Floating tooltip during drag */}
    {isDragging && createPortal(
      <div
        ref={tooltipTextRef}
        data-ui="knob-popup"
        className="fixed pointer-events-none z-[99990] px-2 py-1 bg-dark-bgSecondary border border-dark-borderLight rounded text-[11px] font-mono text-text-primary shadow-xl transform -translate-x-1/2 -translate-y-full"
        style={{
          left: (knobRef.current?.getBoundingClientRect().left || 0) + knobSize / 2,
          top: (knobRef.current?.getBoundingClientRect().top || 0) - 8,
        }}
      >
        {shownText}
      </div>,
      knobRef.current?.ownerDocument.body ?? document.body
    )}

    {/* Mobile numeric input modal */}
    {showNumericInput && (
      <div
        className="dialog-screen fixed inset-0 z-[99990] bg-dark-bg/50 flex items-center justify-center"
        onClick={() => setShowNumericInput(false)}
      >
        <div
          data-ui="knob-popup"
          className="bg-dark-bgSecondary rounded-lg p-6 shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="text-sm font-mono text-text-secondary mb-3">
            {label || 'Value'}
          </div>
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            defaultValue={value}
            autoFocus
            className="w-full px-4 py-3 text-lg font-mono bg-dark-bg border-2 border-accent-primary rounded-lg text-text-primary focus:outline-none"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                handleNumericSubmit(parseFloat(e.currentTarget.value));
              } else if (e.key === 'Escape') {
                setShowNumericInput(false);
              }
            }}
          />
          <div className="flex gap-2 mt-4">
            <button data-ui="button"
              onClick={() => handleNumericSubmit(parseFloat((document.querySelector('input[type="number"]') as HTMLInputElement)?.value || String(value)))}
              className="flex-1 py-2 bg-accent-primary text-text-inverse rounded-lg font-mono text-sm"
            >
              OK
            </button>
            <button data-ui="button"
              onClick={() => setShowNumericInput(false)}
              className="flex-1 py-2 bg-dark-bgTertiary text-text-secondary rounded-lg font-mono text-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    )}

    {/* Mobile preset menu */}
    {showPresetMenu && (
      <div
        className="fixed inset-0 z-[99990] bg-dark-bg/50"
        onClick={() => setShowPresetMenu(false)}
      >
        <div
          data-ui="knob-popup"
          className="absolute bg-dark-bgSecondary rounded-lg shadow-xl p-2 min-w-[120px]"
          style={{
            left: `${menuPosition.x}px`,
            top: `${menuPosition.y}px`,
            transform: 'translate(-50%, -100%) translateY(-8px)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="text-xs font-mono text-text-muted text-center mb-2 px-2 py-1">
            {label || 'Preset'}
          </div>
          {[0, 0.25, 0.5, 0.75, 1].map((preset) => {
            const presetValue = min + preset * (max - min);
            return (
              <button
                key={preset}
                onClick={() => handlePresetSelect(presetValue)}
                className="w-full px-3 py-2 text-sm font-mono text-text-secondary hover:bg-accent-primary hover:text-text-inverse rounded transition-colors"
              >
                {(preset * 100).toFixed(0)}% ({formatValueDisplay(presetValue)}{unit})
              </button>
            );
          })}
        </div>
      </div>
    )}
    </>
  );
}, (prevProps, nextProps) => {
  // Custom comparison for optimal memoization
  // onChange/onChangeRef handled via ref — no need to compare
  // When imperativeSubscribe OR paramKey is active, ignore a `value` the knob already
  // shows — the DOM is updated via ref on each CC, React re-render would duplicate.
  // A value set elsewhere (preset, undo) differs from what is shown and renders.
  const fastKey = nextProps.paramKey ?? nextProps.imperativeSubscribe;
  let valueStable = prevProps.value === nextProps.value;
  if (fastKey != null) {
    const last = fastPathLastValue.has(prevProps) ? fastPathLastValue.get(prevProps) : prevProps.value;
    fastPathLastValue.set(prevProps, nextProps.value);
    valueStable = nextProps.value === last
      || Math.abs(propsNorm(nextProps) - (fastPathShown.get(prevProps) ?? propsNorm(prevProps))) < SHOWN_EPSILON;
    if (!valueStable) fastPathNews.add(nextProps);
  }
  return (
    valueStable &&
    prevProps.displayValue === nextProps.displayValue &&
    prevProps.isActive === nextProps.isActive &&
    prevProps.min === nextProps.min &&
    prevProps.max === nextProps.max &&
    prevProps.label === nextProps.label &&
    prevProps.color === nextProps.color &&
    prevProps.size === nextProps.size &&
    prevProps.disabled === nextProps.disabled &&
    prevProps.hideValue === nextProps.hideValue &&
    prevProps.imperativeSubscribe === nextProps.imperativeSubscribe &&
    prevProps.paramKey === nextProps.paramKey &&
    prevProps.modulationLane === nextProps.modulationLane
  );
});

Knob.displayName = 'Knob';
