/** A pen on a drawn pad of Up Rough Ting presses that pad alone. */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useTingPadPressure } from '../up-rough-ting/useTingPadPressure';

afterEach(cleanup);

it('sends the pressure of each pen for the pad it went down on, 0 when it is up, and nothing for a mouse', () => {
  const send = vi.fn();
  const Pads = () => {
    const press = useTingPadPressure(send);
    return <>{[3, 7].map((pad) => <button key={pad} onPointerDown={() => press(pad)}>{`pad ${pad}`}</button>)}<p>beside</p></>;
  };
  const { unmount } = render(<Pads />);
  const pen = (pointerId: number, pressure: number) => ({ pointerId, pressure, pointerType: 'pen' });
  const take = () => send.mock.calls.splice(0);
  fireEvent.pointerDown(screen.getByText('pad 3'), pen(1, 0.2));
  fireEvent.pointerDown(screen.getByText('pad 7'), pen(2, 0.4));
  expect(take()).toEqual([[3, 51], [7, 102]]);
  fireEvent.pointerMove(document.body, pen(1, 0.8));
  fireEvent.pointerMove(document.body, pen(1, 0.8)); // no change, nothing sent
  fireEvent.pointerUp(document.body, pen(2, 0));
  expect(take()).toEqual([[3, 204], [7, 0]]);
  fireEvent.pointerDown(screen.getByText('beside'), pen(3, 0.6));
  fireEvent.pointerDown(screen.getByText('pad 7'), { pointerId: 4, pressure: 0.5, pointerType: 'mouse' });
  fireEvent.pointerUp(screen.getByText('pad 7'), { pointerId: 4, pressure: 0, pointerType: 'mouse' });
  expect(take()).toEqual([]);
  unmount();
  expect(take()).toEqual([[3, 0]]);
});
