import { describe, it, expect } from 'vitest';
import { Suspense } from 'react';
import { renderToString } from 'react-dom/server';
import { lazyNoSuspend } from '../lazyNoSuspend';

const Real = ({ label }: { label: string }) => <b>{label}</b>;
const Spinner = () => <i>loading</i>;

describe('lazyNoSuspend', () => {
  it('renders the fallback, not a Suspense boundary, while the chunk is not loaded', () => {
    const Lazy = lazyNoSuspend(() => Promise.resolve({ default: Real }), Spinner);
    const html = renderToString(<Suspense fallback={<u>suspended</u>}><Lazy label="x" /></Suspense>);
    expect(html).toContain('loading');
    expect(html).not.toContain('suspended');
  });

  it('renders the component on the first render once preload resolved', async () => {
    let loads = 0;
    const Lazy = lazyNoSuspend(() => { loads++; return Promise.resolve({ default: Real }); }, Spinner);
    await Promise.all([Lazy.preload(), Lazy.preload()]);
    expect(loads).toBe(1);
    expect(renderToString(<Lazy label="ready" />)).toContain('<b>ready</b>');
  });

  it('lets a failed preload be tried again', async () => {
    let fail = true;
    const Lazy = lazyNoSuspend(() => (fail ? Promise.reject(new Error('offline')) : Promise.resolve({ default: Real })));
    await expect(Lazy.preload()).rejects.toThrow('offline');
    fail = false;
    await Lazy.preload();
    expect(renderToString(<Lazy label="again" />)).toContain('again');
  });
});
