// @vitest-environment happy-dom
/** The view crashed with "Maximum update depth exceeded": its channel selector built new objects on every read. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ClipLauncherView } from '../ClipLauncherView';
import { useTrackerStore } from '@stores/useTrackerStore';

afterEach(cleanup);

describe('clip launcher view', () => {
  it('renders the open song with one column per channel', () => {
    const count = useTrackerStore.getState().patterns[0].channels.length;
    expect(count).toBeGreaterThan(0);
    render(<ClipLauncherView />);
    expect(screen.getByText('Scenes')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Stop (?!all)/ })).toHaveLength(count);
  });
});
