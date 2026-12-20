import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { BootLook } from '../BootLook';

// LOAD-SPINNER-3 (owner 2026-12-17): loading screens keep the default look until the UI draws.
// The theme's global rules (`body *` fonts, square corners) cannot reach into a shadow root.
describe('BootLook', () => {
  it('shows the boot screen look in its own shadow root with its own text', () => {
    const boot = document.createElement('div');
    boot.id = 'boot-screen';
    boot.attachShadow({ mode: 'open' }).innerHTML =
      '<style>.spinner{border-radius:50%}</style><div class="screen"><img class="logo" src="/icon.svg" alt="" width="72" height="72"><div class="spinner"></div><div class="text">DEViLBOX</div></div>';
    document.body.appendChild(boot);

    const { container } = render(<BootLook text="Initializing audio engine..." />);
    const root = (container.firstChild as HTMLElement).shadowRoot!;
    expect(root.querySelector('.spinner')).not.toBeNull();
    expect(root.querySelector('style')?.textContent).toContain('border-radius:50%');
    expect(root.querySelector('.text')?.textContent).toBe('Initializing audio engine...');
    expect(container.querySelector('.spinner')).toBeNull(); // nothing in the light DOM for theme rules to match
    boot.remove();
  });
});
