import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SheetOverlayRecord } from '../storage/types';
import { useCampaignStore } from '../store/campaignStore';
import { parseCounterInput, SheetOverlayLayer } from './SheetOverlayLayer';

// jsdom has no PointerEvent, so fireEvent.pointer* would drop clientX. Use a MouseEvent-based stand-in.
if (typeof window.PointerEvent === 'undefined') {
  class TestPointerEvent extends MouseEvent {
    pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
    }
  }
  (window as unknown as { PointerEvent: typeof TestPointerEvent }).PointerEvent = TestPointerEvent;
}

const P = 'ovl';
const ID = 'c1';

let overlays: SheetOverlayRecord[];
const adjust = vi.fn();
const update = vi.fn();
const remove = vi.fn();

function renderLayer(editMode: boolean, selectedOverlayId: string | null = null) {
  const ui = (edit: boolean) => (
    <SheetOverlayLayer
      sheetId="s1"
      sheetKind="image"
      currentPage={1}
      overlays={overlays}
      editMode={edit}
      placementTool={null}
      selectedOverlayId={selectedOverlayId}
      onPlaced={() => {}}
      onSelectOverlay={() => {}}
      testIdPrefix={P}
    />
  );
  const r = render(
    <div>
      <button data-testid="outside">outside</button>
      {ui(editMode)}
    </div>
  );
  return {
    ...r,
    setEdit: (edit: boolean) =>
      r.rerender(
        <div>
          <button data-testid="outside">outside</button>
          {ui(edit)}
        </div>
      ),
  };
}

const val = () => screen.getByTestId(`${P}-overlay-val-${ID}`);
const dec = () => screen.queryByTestId(`${P}-overlay-dec-${ID}`);
const inc = () => screen.queryByTestId(`${P}-overlay-inc-${ID}`);
const box = () => screen.queryByTestId(`${P}-overlay-val-input-${ID}`) as HTMLInputElement | null;

function longPress(el: HTMLElement) {
  fireEvent.pointerDown(el, { clientX: 10, clientY: 10 });
  act(() => {
    vi.advanceTimersByTime(520);
  });
  fireEvent.pointerUp(el, { clientX: 10, clientY: 10 });
  fireEvent.click(el);
}

describe('Counter pins (Stage 8i)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    overlays = [{ id: ID, kind: 'counter', xPct: 50, yPct: 50, value: 4, label: 'Slots' }];
    adjust.mockReset();
    update.mockReset();
    remove.mockReset();
    useCampaignStore.setState({
      removePlayerSheetOverlay: remove,
      adjustPlayerSheetOverlayCounter: adjust,
      updatePlayerSheetOverlay: update,
    } as never);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('parseCounterInput keeps whole numbers, rounds decimals, rejects junk', () => {
    expect(parseCounterInput('7')).toBe(7);
    expect(parseCounterInput(' -3 ')).toBe(-3);
    expect(parseCounterInput('2.6')).toBe(3);
    expect(parseCounterInput('')).toBeNull();
    expect(parseCounterInput('   ')).toBeNull();
    expect(parseCounterInput('abc')).toBeNull();
    expect(parseCounterInput('1e400')).toBeNull();
  });

  it('locked: buttons hidden until tap, step works, tap outside hides them', () => {
    renderLayer(false);
    expect(val().textContent).toBe('4');
    expect(dec()).toBeNull();
    expect(inc()).toBeNull();

    fireEvent.click(val());
    expect(dec()).not.toBeNull();
    expect(inc()).not.toBeNull();

    fireEvent.click(inc()!);
    fireEvent.click(dec()!);
    fireEvent.click(dec()!);
    expect(adjust.mock.calls).toEqual([
      ['s1', ID, 1],
      ['s1', ID, -1],
      ['s1', ID, -1],
    ]);

    fireEvent.pointerDown(screen.getByTestId('outside'));
    expect(dec()).toBeNull();
    expect(inc()).toBeNull();

    // Second tap on the number toggles them closed too.
    fireEvent.click(val());
    fireEvent.click(val());
    expect(inc()).toBeNull();
  });

  it('long-press opens a number box; Enter saves a negative value', () => {
    renderLayer(false);
    longPress(val());
    expect(box()).not.toBeNull();
    expect(box()!.value).toBe('4');
    expect(inc()).toBeNull(); // the long-press click did not toggle buttons open
    fireEvent.change(box()!, { target: { value: '-3' } });
    fireEvent.keyDown(box()!, { key: 'Enter' });
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith('s1', ID, { value: -3 });
    expect(box()).toBeNull();
  });

  it('tap outside saves the typed value; Escape cancels', () => {
    renderLayer(false);
    longPress(val());
    fireEvent.change(box()!, { target: { value: '12' } });
    fireEvent.pointerDown(screen.getByTestId('outside'));
    expect(update).toHaveBeenCalledWith('s1', ID, { value: 12 });
    expect(box()).toBeNull();

    update.mockReset();
    longPress(val());
    fireEvent.change(box()!, { target: { value: '99' } });
    fireEvent.keyDown(box()!, { key: 'Escape' });
    expect(box()).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it('bad input keeps the old value; decimals round', () => {
    renderLayer(false);
    longPress(val());
    fireEvent.change(box()!, { target: { value: '' } });
    fireEvent.keyDown(box()!, { key: 'Enter' });
    expect(update).not.toHaveBeenCalled();

    longPress(val());
    fireEvent.change(box()!, { target: { value: '2.6' } });
    fireEvent.keyDown(box()!, { key: 'Enter' });
    expect(update).toHaveBeenCalledWith('s1', ID, { value: 3 });
  });

  it('a short press or a press that moves does not open the number box', () => {
    renderLayer(false);
    fireEvent.pointerDown(val(), { clientX: 10, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.pointerUp(val());
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(box()).toBeNull();

    fireEvent.pointerDown(val(), { clientX: 10, clientY: 10 });
    fireEvent.pointerMove(val(), { clientX: 40, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(box()).toBeNull();
  });

  it('unlocked (Edit pins): no buttons, no number box, and switching closes open ones', () => {
    const { setEdit } = renderLayer(false);
    fireEvent.click(val());
    expect(inc()).not.toBeNull();
    setEdit(true);
    expect(inc()).toBeNull();
    expect(val().tagName).toBe('SPAN');

    fireEvent.click(val());
    expect(inc()).toBeNull();
    fireEvent.pointerDown(val(), { clientX: 10, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(box()).toBeNull();
  });

  it('finger lift on the new number box keeps it open and focused (iPad keyboard refocus)', () => {
    renderLayer(false);
    fireEvent.pointerDown(val(), { clientX: 10, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(520);
    });
    // The finger lifts on the box that replaced the number.
    fireEvent.pointerUp(box()!, { clientX: 10, clientY: 10 });
    expect(box()).not.toBeNull();
    expect(document.activeElement).toBe(box());
    expect(update).not.toHaveBeenCalled();
  });

  it('delete × ignores a stray touch click that did not start on it', () => {
    renderLayer(true, ID);
    const del = screen.getByTestId(`${P}-overlay-del-${ID}`);
    // Click retargeted onto × from a press that began on the pin (detail 1 = pointer click).
    fireEvent.click(del, { detail: 1 });
    expect(remove).not.toHaveBeenCalled();
    // A real press on the × deletes.
    fireEvent.pointerDown(del, { clientX: 5, clientY: 5 });
    fireEvent.click(del, { detail: 1 });
    expect(remove).toHaveBeenCalledWith('s1', ID);
  });

  it('an abandoned press on × is forgotten once the pin itself is pressed', () => {
    renderLayer(true, ID);
    const del = screen.getByTestId(`${P}-overlay-del-${ID}`);
    const pin = screen.getByTestId(`${P}-overlay-${ID}`);
    // Press × then slide off: pointerdown with no click.
    fireEvent.pointerDown(del, { clientX: 5, clientY: 5 });
    // Later tap on the pin whose click lands on × after a layout shift.
    fireEvent.pointerDown(pin, { clientX: 1, clientY: 1 });
    fireEvent.pointerUp(pin, { clientX: 1, clientY: 1 });
    fireEvent.click(del, { detail: 1 });
    expect(remove).not.toHaveBeenCalled();
  });

  it('delete × still works from the keyboard (click with detail 0)', () => {
    renderLayer(true, ID);
    fireEvent.click(screen.getByTestId(`${P}-overlay-del-${ID}`), { detail: 0 });
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
