/**
 * The WAM Ping Pong Delay connects its enabled graph in connectNodes() and its
 * `status` setter starts with `_input.disconnect(_output)`, a link that only
 * exists after a bypass. Forcing the enable path made that disconnect throw
 * InvalidAccessError, the effect never initialised and a master chain at
 * wet 100% went silent.
 */
import { describe, it, expect } from 'vitest';
import { engageWamPluginStatus } from '../wamPluginStatus';

class FakePingPongNode {
  isEnabled = true;
  /** Links from _input, as connectNodes() leaves them. */
  links = new Set(['feedback', 'dry']);
  private disconnect(target: string): void {
    if (!this.links.delete(target)) throw new Error('the given destination is not connected.');
  }
  set status(sig: boolean) {
    if (this.isEnabled === sig) return;
    this.isEnabled = sig;
    if (sig) {
      this.disconnect('output');
      this.links.add('feedback').add('dry');
    } else {
      this.disconnect('feedback');
      this.disconnect('dry');
      this.links.add('output');
    }
  }
}

describe('WAM Ping Pong Delay status setter', () => {
  it('does not throw and leaves the enabled graph untouched', () => {
    const n = new FakePingPongNode();
    expect(() => engageWamPluginStatus(n)).not.toThrow();
    expect(n.isEnabled).toBe(true);
    expect([...n.links].sort()).toEqual(['dry', 'feedback']);
  });

  it('bypass and re-enable still work afterwards', () => {
    const n = new FakePingPongNode();
    engageWamPluginStatus(n);
    n.status = false;
    expect([...n.links]).toEqual(['output']);
    n.status = true;
    expect([...n.links].sort()).toEqual(['dry', 'feedback']);
  });
});
