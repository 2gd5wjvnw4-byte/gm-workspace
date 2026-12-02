import { describe, expect, it } from 'vitest';
import { deskFreeArea, placeCardPopover } from './cardPopoverPlacement';

const bounds = { top: 0, bottom: 800, left: 0, right: 1000 };
const card = (top: number, left: number, w: number, h: number, s = 1) => ({
  layer: { top, left, bottom: top + h * s, right: left + w * s },
  anchor: { top, left, bottom: top + 48 * s, right: left + w * s },
});

describe('placeCardPopover', () => {
  it('opens downward with room below', () => {
    const p = placeCardPopover({ ...card(100, 300, 360, 400), bounds, scale: 1, cardWidth: 360 });
    expect(p.up).toBe(false);
    expect(p.offset).toBe(52);
    expect(p.maxHeight).toBe(260);
    expect(p.width).toBe(336);
    expect(p.left).toBe(12);
  });

  it('opens upward when the card is low, capped to the room above', () => {
    const p = placeCardPopover({ ...card(700, 300, 360, 400), bounds, scale: 1, cardWidth: 360 });
    expect(p.up).toBe(true);
    expect(p.offset).toBe(404);
    expect(p.maxHeight).toBe(260);
    const tight = placeCardPopover({ ...card(20, 300, 360, 400), bounds: { ...bounds, bottom: 200 }, scale: 1, cardWidth: 360 });
    expect(tight.up).toBe(false);
    expect(tight.maxHeight).toBe(116);
  });

  it('works in card px at Desk zoom 50%', () => {
    const p = placeCardPopover({ ...card(700, 300, 360, 400, 0.5), bounds, scale: 0.5, cardWidth: 360 });
    expect(p.up).toBe(true);
    expect(p.offset).toBe(404);
    // above = 688 screen px = 1376 card px, capped at 260
    expect(p.maxHeight).toBe(260);
  });

  it('is at least 260 wide on a narrow card and stays inside the view', () => {
    const left = placeCardPopover({ ...card(100, -100, 240, 400), bounds, scale: 1, cardWidth: 240 });
    expect(left.width).toBe(260);
    expect(-100 + left.left).toBe(12);
    const right = placeCardPopover({ ...card(100, 900, 240, 400), bounds, scale: 1, cardWidth: 240 });
    expect(900 + right.left + right.width).toBe(988);
  });

  it('never gets wider than the view', () => {
    const p = placeCardPopover({ ...card(100, 0, 240, 400, 1.5), bounds: { ...bounds, right: 300 }, scale: 1.5, cardWidth: 240 });
    expect(p.width).toBe(184);
  });
});

describe('deskFreeArea', () => {
  const canvas = { top: 100, bottom: 900, left: 0, right: 1000 };
  it('starts below the toolbar', () => {
    expect(deskFreeArea(canvas, 170)).toEqual({ ...canvas, top: 170 });
  });
  it('keeps the canvas top when there is no toolbar or it sits above', () => {
    expect(deskFreeArea(canvas, null)).toEqual(canvas);
    expect(deskFreeArea(canvas, 50)).toEqual(canvas);
  });
  it('keeps every side of a real DOMRect-like object (sides on the prototype)', () => {
    const rectLike = Object.create({ top: 100, bottom: 900, left: 0, right: 1000 });
    expect(deskFreeArea(rectLike, 170)).toEqual({ top: 170, bottom: 900, left: 0, right: 1000 });
    expect(deskFreeArea(rectLike, null)).toEqual({ top: 100, bottom: 900, left: 0, right: 1000 });
  });
  it('never goes past the canvas bottom', () => {
    expect(deskFreeArea(canvas, 2000).top).toBe(900);
  });
  it('a low card next to the toolbar opens downward or is capped below the toolbar', () => {
    const area = deskFreeArea({ top: 0, bottom: 800, left: 0, right: 1000 }, 72);
    const p = placeCardPopover({
      anchor: { top: 300, bottom: 344, left: 100, right: 460 },
      layer: { top: 300, bottom: 1000, left: 100, right: 460 },
      bounds: { ...area, bottom: 400 },
      scale: 1,
      cardWidth: 360,
    });
    expect(p.up).toBe(true);
    // room above = 300 - 72 - 12 - 4 = 212, capped at 260 → 212: the list ends below the toolbar
    expect(p.maxHeight).toBe(212);
  });
});
