/** SWITCH-RED-FOCUS-FRAME: a mouse click on an on/off switch draws no accent frame; keyboard focus still shows one. */
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Db303Switch } from '../Db303SilverLook';
import { TouchToggle } from '../mockParts';

describe('on/off switches', () => {
  for (const [name, Switch] of [['Db303Switch', Db303Switch], ['TouchToggle', TouchToggle]] as const) {
    it(`${name}: the ring is for keyboard focus only`, () => {
      const html = renderToStaticMarkup(<Switch label="Accent" value={false} onChange={() => {}} />);
      const classes = /role="switch"[^>]*class="([^"]*)"/.exec(html)?.[1].split(' ') ?? [];
      expect(classes).toContain('focus-visible:ring-1');
      expect(classes.filter((c) => c.startsWith('focus:ring'))).toEqual([]);
    });
  }
});
