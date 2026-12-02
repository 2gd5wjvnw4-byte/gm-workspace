// Where a card's pop-up list opens, so it stays inside the Desk view.
// Inputs are screen rects; outputs are in card px (the card is drawn scaled by
// the Desk zoom), measured from the card's popover layer.

export interface ScreenRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface CardPopoverInput {
  /** The row the list opens from (the card's title row). */
  anchor: ScreenRect;
  /** The card's popover layer, which covers the card. */
  layer: ScreenRect;
  /** The visible Desk area. */
  bounds: ScreenRect;
  scale: number;
  cardWidth: number;
  minWidth?: number;
  maxHeight?: number;
}

export interface CardPopoverPlacement {
  up: boolean;
  /** Distance from the layer's top (down) or bottom (up), in card px. */
  offset: number;
  left: number;
  width: number;
  maxHeight: number;
}

const EDGE_MARGIN = 12;
const GAP = 4;
const BODY_PADDING = 12;
// Same rule as the card's ⋯ menu: open upward only when below is tight and above is roomier.
const MIN_ROOM_BELOW = 240;
const MIN_HEIGHT = 96;

export function placeCardPopover({
  anchor,
  layer,
  bounds,
  scale,
  cardWidth,
  minWidth = 260,
  maxHeight = 260,
}: CardPopoverInput): CardPopoverPlacement {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;

  const below = bounds.bottom - anchor.bottom - EDGE_MARGIN;
  const above = anchor.top - bounds.top - EDGE_MARGIN;
  const up = below < MIN_ROOM_BELOW && above > below;
  const room = Math.max(MIN_HEIGHT, (up ? above : below) / s - GAP);
  const height = Math.min(maxHeight, room);
  const offset = up
    ? (layer.bottom - anchor.top) / s + GAP
    : (anchor.bottom - layer.top) / s + GAP;

  const viewWidth = Math.max(0, (bounds.right - bounds.left - 2 * EDGE_MARGIN) / s);
  const width = Math.min(Math.max(cardWidth - 2 * BODY_PADDING, minWidth), viewWidth);

  let screenLeft = layer.left + BODY_PADDING * s;
  const maxLeft = bounds.right - EDGE_MARGIN - width * s;
  const minLeft = bounds.left + EDGE_MARGIN;
  if (screenLeft > maxLeft) screenLeft = maxLeft;
  if (screenLeft < minLeft) screenLeft = minLeft;
  const left = (screenLeft - layer.left) / s;

  return {
    up,
    offset: Math.round(offset),
    left: Math.round(left),
    width: Math.round(width),
    maxHeight: Math.round(height),
  };
}

/** The part of the Desk view a pop-up may use: the canvas, minus the floating
 * Desk toolbar along its top. The toolbar row spans the full width, so its
 * bottom edge becomes the top of the free area. */
export function deskFreeArea(canvas: ScreenRect, toolbarBottom: number | null): ScreenRect {
  // Copy each side by name: a DOMRect keeps them on its prototype, so `...canvas` would drop them.
  const area = { top: canvas.top, bottom: canvas.bottom, left: canvas.left, right: canvas.right };
  if (toolbarBottom == null || !Number.isFinite(toolbarBottom)) return area;
  return { ...area, top: Math.max(area.top, Math.min(toolbarBottom, area.bottom)) };
}

/** Measures the free Desk area around an element inside the Desk canvas.
 * Outside a Desk (tests, other screens) it falls back to the window. */
export function measureDeskFreeArea(el: Element): ScreenRect {
  const canvas = el.closest('[data-testid="desk-canvas"]');
  if (!canvas) {
    return { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
  }
  const toolbar = canvas.querySelector('[data-testid="desk-toolbar"]');
  return deskFreeArea(
    canvas.getBoundingClientRect(),
    toolbar ? toolbar.getBoundingClientRect().bottom : null
  );
}
