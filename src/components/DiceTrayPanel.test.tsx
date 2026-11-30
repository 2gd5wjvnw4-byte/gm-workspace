import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clampTrayPosition,
  DICE_TRAY_POS_KEY,
  DiceTrayPanel,
  loadTrayPosition,
} from './DiceTrayPanel';

const TRAY_W = 400;
const TRAY_H = 160;

// jsdom has no PointerEvent, so fireEvent.pointer* would drop clientX/pointerId. Use a MouseEvent-based stand-in.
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

function stubTrayRect(left: number, top: number) {
  const tray = screen.getByTestId('dice-tray-panel');
  vi.spyOn(tray, 'getBoundingClientRect').mockImplementation(() => {
    // Follow the inline style once the tray has been moved.
    const l = tray.style.top ? parseFloat(tray.style.left) : left;
    const t = tray.style.top ? parseFloat(tray.style.top) : top;
    return {
      left: l,
      top: t,
      right: l + TRAY_W,
      bottom: t + TRAY_H,
      width: TRAY_W,
      height: TRAY_H,
      x: l,
      y: t,
      toJSON: () => ({}),
    } as DOMRect;
  });
  return tray;
}

function setViewport(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
}

function drag(grip: HTMLElement, from: [number, number], to: [number, number]) {
  fireEvent.pointerDown(grip, { pointerId: 1, clientX: from[0], clientY: from[1] });
  fireEvent.pointerMove(grip, { pointerId: 1, clientX: to[0], clientY: to[1] });
  fireEvent.pointerUp(grip, { pointerId: 1, clientX: to[0], clientY: to[1] });
}

// Node 26 exposes its own empty localStorage global that hides jsdom's, so give each test a simple in-memory one.
function installMemoryStorage() {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  });
}

describe('Dice tray drag (Stage 8h)', () => {
  beforeEach(() => {
    installMemoryStorage();
    setViewport(1180, 820);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('clampTrayPosition keeps the whole tray inside the viewport', () => {
    const size = { width: TRAY_W, height: TRAY_H };
    const vp = { width: 1000, height: 700 };
    expect(clampTrayPosition({ x: 100, y: 100 }, size, vp)).toEqual({ x: 100, y: 100 });
    expect(clampTrayPosition({ x: -50, y: -50 }, size, vp)).toEqual({ x: 8, y: 8 });
    expect(clampTrayPosition({ x: 5000, y: 5000 }, size, vp)).toEqual({ x: 592, y: 532 });
    // Tray bigger than viewport: pin to the top-left gap, never negative.
    expect(clampTrayPosition({ x: 300, y: 300 }, size, { width: 200, height: 100 })).toEqual({
      x: 8,
      y: 8,
    });
  });

  it('loadTrayPosition ignores bad saved data', () => {
    localStorage.setItem(DICE_TRAY_POS_KEY, 'not json');
    expect(loadTrayPosition()).toBeNull();
    localStorage.setItem(DICE_TRAY_POS_KEY, JSON.stringify({ x: 'a', y: 2 }));
    expect(loadTrayPosition()).toBeNull();
    localStorage.setItem(DICE_TRAY_POS_KEY, JSON.stringify({ x: 12, y: 34 }));
    expect(loadTrayPosition()).toEqual({ x: 12, y: 34 });
  });

  it('starts at bottom center, moves when the grip is dragged, and saves the spot', () => {
    render(<DiceTrayPanel open deskMode={false} onClose={() => {}} />);
    const tray = stubTrayRect(390, 586);
    expect(tray.style.bottom).toBe('74px');
    expect(tray.dataset.moved).toBe('false');

    drag(screen.getByTestId('dice-tray-grip'), [590, 590], [300, 200]);

    // Pointer offset inside tray was (200, 4), so top-left = (100, 196).
    expect(tray.style.left).toBe('100px');
    expect(tray.style.top).toBe('196px');
    expect(tray.style.bottom).toBe('');
    expect(tray.style.transform).toBe('');
    expect(JSON.parse(localStorage.getItem(DICE_TRAY_POS_KEY)!)).toEqual({ x: 100, y: 196 });
  });

  it('restores the saved spot when the tray mounts again (reload)', () => {
    localStorage.setItem(DICE_TRAY_POS_KEY, JSON.stringify({ x: 120, y: 140 }));
    render(<DiceTrayPanel open deskMode onClose={() => {}} />);
    const tray = screen.getByTestId('dice-tray-panel');
    expect(tray.style.left).toBe('120px');
    expect(tray.style.top).toBe('140px');
    expect(tray.dataset.moved).toBe('true');
  });

  it('clamps a drag past the edge and re-clamps when the window shrinks', () => {
    render(<DiceTrayPanel open deskMode={false} onClose={() => {}} />);
    const tray = stubTrayRect(390, 586);
    drag(screen.getByTestId('dice-tray-grip'), [590, 590], [5000, 5000]);
    expect(tray.style.left).toBe(`${1180 - TRAY_W - 8}px`);
    expect(tray.style.top).toBe(`${820 - TRAY_H - 8}px`);

    act(() => {
      setViewport(820, 600);
      window.dispatchEvent(new Event('resize'));
    });
    expect(tray.style.left).toBe(`${820 - TRAY_W - 8}px`);
    expect(tray.style.top).toBe(`${600 - TRAY_H - 8}px`);
  });

  it('double-tap on the grip resets to bottom center and clears the saved spot', () => {
    localStorage.setItem(DICE_TRAY_POS_KEY, JSON.stringify({ x: 120, y: 140 }));
    render(<DiceTrayPanel open deskMode onClose={() => {}} />);
    const tray = stubTrayRect(120, 140);
    const grip = screen.getByTestId('dice-tray-grip');
    for (let i = 0; i < 2; i++) {
      fireEvent.pointerDown(grip, { pointerId: 1, clientX: 300, clientY: 150 });
      fireEvent.pointerUp(grip, { pointerId: 1, clientX: 300, clientY: 150 });
    }
    expect(tray.style.top).toBe('');
    expect(tray.style.bottom).toBe('16px');
    expect(tray.dataset.moved).toBe('false');
    expect(localStorage.getItem(DICE_TRAY_POS_KEY)).toBeNull();
  });

  it('a single tap on the grip or a tap on a die does not move the tray', () => {
    render(<DiceTrayPanel open deskMode={false} onClose={() => {}} />);
    const tray = stubTrayRect(390, 586);
    const grip = screen.getByTestId('dice-tray-grip');
    fireEvent.pointerDown(grip, { pointerId: 1, clientX: 590, clientY: 590 });
    fireEvent.pointerUp(grip, { pointerId: 1, clientX: 590, clientY: 590 });
    fireEvent.click(screen.getByTestId('dice-tray-die-d6'));
    expect(tray.style.bottom).toBe('74px');
    expect(localStorage.getItem(DICE_TRAY_POS_KEY)).toBeNull();
    expect((screen.getByTestId('dice-tray-input') as HTMLInputElement).value).toBe('1d6');
  });

  it('re-clamps when the tray itself grows (dice badges added near the right edge)', () => {
    let observerCb: (() => void) | null = null;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          observerCb = cb;
        }
        observe() {}
        disconnect() {}
      }
    );
    localStorage.setItem(DICE_TRAY_POS_KEY, JSON.stringify({ x: 1180 - TRAY_W - 8, y: 300 }));
    render(<DiceTrayPanel open deskMode={false} onClose={() => {}} />);
    const tray = screen.getByTestId('dice-tray-panel');
    expect(tray.style.width).toBe('max-content');
    // Tray grows 40px wider after badges appear.
    vi.spyOn(tray, 'getBoundingClientRect').mockImplementation(
      () => ({ left: 0, top: 0, right: 0, bottom: 0, width: TRAY_W + 40, height: TRAY_H, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    );
    expect(observerCb).not.toBeNull();
    act(() => observerCb!());
    expect(tray.style.left).toBe(`${1180 - TRAY_W - 40 - 8}px`);
  });
});
