/**
 * The Up Rough logo for the FT2 toolbar logo slot. It draws itself once per app load, stops on the
 * complete logo and stays still there (every animation paused, so nothing runs while idle). Later
 * mounts, and prefers-reduced-motion, show the complete logo at once.
 *
 * The drawing is the shared file (upRoughLogoSvg.ts), not a copy. Three changes are made to its text:
 * white becomes currentColor (the theme's text colour, so it reads on light and dark), the keyframe
 * names get a prefix and the root id is dropped (the visualizer may show the same file at the same
 * time), and the view is cropped to the complete logo, because most of the 640 x 480 canvas is empty.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { loadUpRoughLogoSvg, upRoughLogoInner } from '@components/visualization/upRoughLogoSvg';

export interface UpRoughLogoProps {
  className?: string;
}

/** A time inside the span where the logo stands complete and still (measured: 7.0 s to 7.4 s). */
const COMPLETE_MS = 7200;
/** The complete logo covers x 56..581, y 184..292 of the canvas (measured at COMPLETE_MS); 10 units of air. */
const VIEW_BOX = '46 174 546 129';

let played = false;

export const UpRoughLogo: React.FC<UpRoughLogoProps> = ({ className }) => {
  const ref = useRef<SVGSVGElement>(null);
  // One object for the life of the mount: React writes innerHTML again (and so restarts the animation)
  // each time it is handed a new dangerouslySetInnerHTML object.
  const [inner, setInner] = useState<{ __html: string } | undefined>();

  useEffect(() => {
    let live = true;
    loadUpRoughLogoSvg()
      .then((text) => {
        if (!live) return;
        setInner({ __html: upRoughLogoInner(text, 'toolbar') });
      })
      .catch((err: unknown) => console.error('Failed to load the Up Rough logo:', err));
    return () => { live = false; };
  }, []);

  useLayoutEffect(() => {
    const svg = ref.current;
    if (!svg || !inner) return;
    const animations = svg.getAnimations?.({ subtree: true }) ?? [];
    const hold = () => animations.forEach((a) => { a.pause(); a.currentTime = COMPLETE_MS; });
    const still = played || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    played = true;
    if (still) { hold(); return; }
    const timer = setTimeout(hold, COMPLETE_MS);
    return () => clearTimeout(timer);
  }, [inner]);

  // The view box is set before the file arrives, so the slot has its final size from the first frame.
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={VIEW_BOX}
      role="img"
      aria-label="Up Rough"
      data-up-rough-logo=""
      className={className}
      dangerouslySetInnerHTML={inner}
    />
  );
};
