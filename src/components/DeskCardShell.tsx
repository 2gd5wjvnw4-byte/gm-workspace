import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  DESK_CARD_HEADER_HEIGHT,
  DESK_GRID_SIZE,
  isDeskDoubleTap,
  resizeDeskCardFromCorner,
  snapToDeskGrid,
  type DeskResizeCorner,
  type DeskTapRecord,
} from '../lib/desk';
import { PAN_THRESHOLD_PX } from '../lib/panzoom';
import {
  measureDeskFreeArea,
  placeCardPopover,
  type CardPopoverPlacement,
} from '../lib/cardPopoverPlacement';
import type { DeskCardRecord } from '../storage/types';

const INTERACTIVE_TAP_SELECTOR =
  'button, input, select, textarea, a, label, [role="button"], [data-desk-card-menu], [role="switch"], [role="checkbox"], [contenteditable="true"], [data-testid^="desk-card-resize-"], [data-testid="node-map-canvas"], [data-desk-card-popover]';

export function measureCardBodyOverflowPx(
  bodyEl: HTMLElement | null,
  cardHeight: number
): number {
  if (!bodyEl) return 0;
  const fallbackBodyHeight = Math.max(0, cardHeight - DESK_CARD_HEADER_HEIGHT);
  let maxOverflow =
    bodyEl.clientHeight > 0
      ? Math.max(0, bodyEl.scrollHeight - bodyEl.clientHeight)
      : Math.max(0, bodyEl.scrollHeight - fallbackBodyHeight);

  const descendants = bodyEl.querySelectorAll<HTMLElement>('*');
  for (let i = 0; i < descendants.length; i += 1) {
    const el = descendants[i];
    if (el.scrollHeight <= 0) continue;
    const styleOverflowY = el.style.overflowY || el.style.overflow;
    let isScrollable =
      styleOverflowY === 'auto' || styleOverflowY === 'scroll';
    if (!isScrollable && typeof window !== 'undefined' && window.getComputedStyle) {
      const computedY = window.getComputedStyle(el).overflowY;
      isScrollable = computedY === 'auto' || computedY === 'scroll';
    }
    if (!isScrollable) continue;
    const descOverflow =
      el.clientHeight > 0
        ? Math.max(0, el.scrollHeight - el.clientHeight)
        : Math.max(0, el.scrollHeight - fallbackBodyHeight);
    if (descOverflow > maxOverflow) {
      maxOverflow = descOverflow;
    }
  }
  return maxOverflow;
}

export interface DeskCardShellProps {
  card: DeskCardRecord;
  scale: number;
  snapToGrid: boolean;
  gridSize?: number;
  locked?: boolean;
  expandedHeight?: number | null;
  isMissingTarget: boolean;
  onBringToFront: (cardId: string) => void;
  onMove: (cardId: string, x: number, y: number) => void;
  onResize: (
    cardId: string,
    rect: { x: number; y: number; width: number; height: number }
  ) => void;
  onToggleMinimize: (cardId: string) => void;
  onClose: (cardId: string) => void;
  onDoubleTap?: (cardId: string, measuredContentHeight: number) => void;
  children?: React.ReactNode;
}

const CORNERS: DeskResizeCorner[] = ['nw', 'ne', 'sw', 'se'];

// Card type shows as a coloured dot; its name heads the ⋯ menu.
const CARD_TYPE_DOTS: Record<DeskCardRecord['type'], string> = {
  scene: 'accent',
  'scene-list': 'accent',
  sheet: 'teal',
  tracker: 'gold',
  clocks: 'red',
  timeline: 'red',
  'clue-matrix': 'red',
  factions: 'red',
  'random-tables': 'red',
  pdf: 'blue',
  page: 'blue',
  map: 'violet',
  'node-map': 'violet',
  notes: 'muted',
};

const CARD_TYPE_NAMES: Record<DeskCardRecord['type'], string> = {
  scene: 'Scene',
  pdf: 'PDF',
  page: 'Page',
  sheet: 'Sheet',
  tracker: 'Tracker',
  'scene-list': 'Scene List',
  'node-map': 'Node Map',
  map: 'Map',
  'random-tables': 'Tables',
  factions: 'Factions',
  timeline: 'Timeline',
  clocks: 'Clocks',
  'clue-matrix': 'Clues',
  notes: 'Notes',
};

const headerIconButtonStyle = (active: boolean): React.CSSProperties => ({
  width: '44px',
  height: '44px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: active ? 'var(--p3)' : 'transparent',
  border: 'none',
  borderRadius: '8px',
  color: 'var(--muted)',
  fontSize: '18px',
  fontWeight: 700,
  cursor: 'pointer',
});

// A card body renders <DeskCardHeaderActions> to put its own controls in the
// card's title row, and <DeskCardMenuItem> to add rows to its ⋯ menu. A portal
// keeps the controls owned by the body (its state, its handlers) while they
// show up in the shell. The other way, lifting every body's state up into
// DeskCanvas, would be a much bigger rewrite.
interface DeskCardTitle {
  title: string;
  subtitle: string | null;
}

interface DeskCardSlots {
  headerEl: HTMLElement | null;
  menuEl: HTMLElement | null;
  popoverEl: HTMLElement | null;
  scale: number;
  cardWidth: number;
  closeMenu: () => void;
  setTitleOverride: (title: DeskCardTitle | null) => void;
  titleCut: boolean;
}

const DeskCardSlotsContext = createContext<DeskCardSlots | null>(null);

/** The card's width in Desk units, or null outside a Desk card. Bodies use it
 * to decide which controls fit in the title row and which go into ⋯. */
export const useDeskCardWidth = (): number | null =>
  useContext(DeskCardSlotsContext)?.cardWidth ?? null;

/** Shows this title (and a small line under it) in the card's own title row.
 * The title stays part of the drag handle, unlike a portaled control. */
export const useDeskCardTitle = (title: string | null, subtitle: string | null = null): void => {
  const setTitleOverride = useContext(DeskCardSlotsContext)?.setTitleOverride;
  useEffect(() => {
    if (!setTitleOverride || title == null) return;
    setTitleOverride({ title, subtitle });
    return () => setTitleOverride(null);
  }, [setTitleOverride, title, subtitle]);
};

/** True when the card's title row cuts its title short ("…"), so a body can
 * show the full name itself. False outside a Desk card or when it all fits. */
export const useDeskCardTitleCut = (): boolean =>
  useContext(DeskCardSlotsContext)?.titleCut ?? false;

/** The card's pop-up layer (above the body, not cut off by it) and the Desk
 * zoom, or null outside a Desk card. Lists that must open past the card's
 * edges render into this layer. */
export const useDeskCardPopover = (): { el: HTMLElement; scale: number } | null => {
  const slots = useContext(DeskCardSlotsContext);
  return slots?.popoverEl ? { el: slots.popoverEl, scale: slots.scale } : null;
};

/** A card's pop-up list (Sheet, Scene, Tracker pickers). It opens in the
 * card's pop-up layer from the title row, downward or upward as room allows,
 * kept inside the Desk view and below the Desk toolbar. It closes on a tap
 * outside the trigger and the list, or on Escape. Outside a Desk card it
 * renders in place under the trigger. */
export const useDeskCardPopoverList = ({
  open,
  cardId,
  cardWidth,
  onClose,
}: {
  open: boolean;
  cardId: string;
  cardWidth: number;
  onClose: () => void;
}) => {
  const popover = useDeskCardPopover();
  const popoverEl = popover?.el ?? null;
  const popoverScale = popover?.scale ?? 1;
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [placement, setPlacement] = useState<CardPopoverPlacement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    if (!open || !popoverEl) {
      setPlacement(null);
      return;
    }
    const header = popoverEl.parentElement?.querySelector(
      `[data-testid="desk-card-header-${cardId}"]`
    );
    if (!header) return;
    setPlacement(
      placeCardPopover({
        anchor: header.getBoundingClientRect(),
        layer: popoverEl.getBoundingClientRect(),
        bounds: measureDeskFreeArea(popoverEl),
        scale: popoverScale,
        cardWidth,
      })
    );
  }, [open, popoverEl, popoverScale, cardId, cardWidth]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      onCloseRef.current();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const positionStyle: React.CSSProperties =
    popoverEl && placement
      ? {
          position: 'absolute',
          ...(placement.up ? { bottom: placement.offset } : { top: placement.offset }),
          left: placement.left,
          width: placement.width,
          maxHeight: placement.maxHeight,
          boxSizing: 'border-box',
          pointerEvents: 'auto',
        }
      : { position: 'absolute', top: 0, left: 0, right: 0, maxHeight: '260px' };

  return {
    triggerRef,
    listRef,
    /** False on the first frame on the Desk, before the list has a place. */
    ready: !popoverEl || placement != null,
    positionStyle,
    wrap: (list: React.ReactElement) => (popoverEl ? createPortal(list, popoverEl) : list),
  };
};

/** The shared look of a pop-up list box and its options. */
export const deskPopoverListStyle: React.CSSProperties = {
  overflowY: 'auto',
  padding: '8px',
  borderRadius: '10px',
  border: '1px solid var(--line2)',
  background: 'var(--panel)',
  boxShadow: '0 10px 28px rgba(0, 0, 0, 0.4)',
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  zIndex: 10,
  touchAction: 'pan-y',
};

export const deskPopoverOptionStyle = (selected: boolean): React.CSSProperties => ({
  width: '100%',
  minHeight: '44px',
  padding: '6px 10px',
  borderRadius: '8px',
  border: selected ? '1px solid var(--accent)' : '1px solid var(--line)',
  background: selected ? 'var(--accentBg)' : 'var(--p2)',
  color: 'var(--text)',
  textAlign: 'left',
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  cursor: 'pointer',
  flexShrink: 0,
});

/** The small ▾ button in a card's title row that opens its pop-up list. */
export const DeskCardPickerButton: React.FC<{
  open: boolean;
  testId: string;
  label: string;
  onToggle: () => void;
}> = ({ open, testId, label, onToggle }) => (
  <button
    type="button"
    data-testid={testId}
    aria-label={label}
    aria-expanded={open}
    aria-haspopup="listbox"
    onClick={onToggle}
    style={{
      width: '44px',
      height: '44px',
      padding: 0,
      borderRadius: '8px',
      border: open ? '1px solid var(--accent)' : '1px solid var(--line)',
      background: open ? 'var(--accentBg)' : 'var(--p3)',
      color: open ? 'var(--accent)' : 'var(--text)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: '14px',
      cursor: 'pointer',
      flexShrink: 0,
    }}
  >
    {open ? '▴' : '▾'}
  </button>
);

/** Hides text on screen but keeps it for screen readers (and for headings
 * that the card's own title row or ledger label now shows). */
export const LEDGER_VISUALLY_HIDDEN: React.CSSProperties = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  padding: 0,
  margin: '-1px',
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

/** One section of a ledger-style card body (look B): the label in a narrow
 * left column and the content beside it; stacked when `wide` is false. With
 * `on` false it renders only its children, so other screens are untouched. */
export const DeskLedgerRow: React.FC<{
  on: boolean;
  wide: boolean;
  label: React.ReactNode;
  testId?: string;
  children?: React.ReactNode;
}> = ({ on, wide, label, testId, children }) => {
  if (!on) return <>{children}</>;
  return (
    <div
      data-testid={testId}
      data-ledger-row={wide ? 'wide' : 'stacked'}
      style={{
        display: wide ? 'grid' : 'flex',
        gridTemplateColumns: wide ? '88px minmax(0, 1fr)' : undefined,
        flexDirection: wide ? undefined : 'column',
        gap: wide ? '10px' : '4px',
        padding: '10px 0',
        borderTop: '1px solid var(--line)',
      }}
    >
      <div
        data-ledger-label
        style={{
          fontSize: '12px',
          fontWeight: 600,
          lineHeight: 1.3,
          color: 'var(--accent)',
          paddingTop: wide ? '2px' : 0,
          overflowWrap: 'anywhere',
        }}
      >
        {label}
      </div>
      <div style={{ minWidth: 0, position: 'relative' }}>{children}</div>
    </div>
  );
};

export const DeskCardHeaderActions: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const slots = useContext(DeskCardSlotsContext);
  // Outside a Desk card there is no title row: show the controls in place.
  if (!slots) return <>{children}</>;
  return slots.headerEl ? createPortal(children, slots.headerEl) : null;
};

export const deskCardMenuItemStyle: React.CSSProperties = {
  minHeight: '44px',
  padding: '0 10px',
  textAlign: 'left',
  background: 'transparent',
  border: 'none',
  borderRadius: '8px',
  color: 'var(--text)',
  fontSize: '14px',
  fontWeight: 600,
  cursor: 'pointer',
};

/** A tappable row in the card's ⋯ menu. Tapping it runs onSelect and closes the menu. */
export const DeskCardMenuItem: React.FC<{
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  testId?: string;
  children?: React.ReactNode;
}> = ({ onSelect, disabled = false, danger = false, testId, children }) => {
  const slots = useContext(DeskCardSlotsContext);
  if (!slots?.menuEl) return null;
  return createPortal(
    <button
      type="button"
      role="menuitem"
      data-testid={testId}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        slots.closeMenu();
        onSelect();
      }}
      style={{
        ...deskCardMenuItemStyle,
        color: disabled ? 'var(--faint)' : danger ? 'var(--red)' : 'var(--text)',
        cursor: disabled ? 'default' : 'pointer',
      }}
    >
      {children}
    </button>,
    slots.menuEl
  );
};

/** A plain info line in the card's ⋯ menu (e.g. a file name). */
export const DeskCardMenuNote: React.FC<{ testId?: string; children?: React.ReactNode }> = ({
  testId,
  children,
}) => {
  const slots = useContext(DeskCardSlotsContext);
  if (!slots?.menuEl) return null;
  return createPortal(
    <div
      data-testid={testId}
      style={{
        padding: '4px 10px 8px',
        fontFamily: 'var(--mono)',
        fontSize: '12px',
        color: 'var(--muted)',
        overflowWrap: 'anywhere',
      }}
    >
      {children}
    </div>,
    slots.menuEl
  );
};

export const DeskCardShell: React.FC<DeskCardShellProps> = ({
  card,
  scale,
  snapToGrid,
  gridSize = DESK_GRID_SIZE,
  locked = false,
  expandedHeight = null,
  isMissingTarget,
  onBringToFront,
  onMove,
  onResize,
  onToggleMinimize,
  onClose,
  onDoubleTap,
  children,
}) => {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const tapDownRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
  } | null>(null);
  const lastTapRef = useRef<DeskTapRecord | null>(null);
  const lastPointerDoubleTapTimeRef = useRef<number>(0);
  const [headerSlotEl, setHeaderSlotEl] = useState<HTMLDivElement | null>(null);
  const [menuSlotEl, setMenuSlotEl] = useState<HTMLDivElement | null>(null);
  const [popoverSlotEl, setPopoverSlotEl] = useState<HTMLDivElement | null>(null);
  const [titleOverride, setTitleOverride] = useState<DeskCardTitle | null>(null);
  const titleRef = useRef<HTMLSpanElement | null>(null);
  const [titleCut, setTitleCut] = useState(false);
  const shownTitle = titleOverride && !card.minimized ? titleOverride.title : card.title;
  // Watch whether the title row cuts the title short; the row's width changes
  // with the card and with the controls a body adds to it.
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    const measure = () => setTitleCut(el.scrollWidth > el.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shownTitle]);
  const [menuOpen, setMenuOpen] = useState(false);
  // Where the ⋯ menu opens: below the button unless there is more room above,
  // and never taller than the room it has (it scrolls instead).
  const [menuPlacement, setMenuPlacement] = useState<{ up: boolean; maxHeight: number }>({
    up: false,
    maxHeight: 480,
  });
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const slots = useMemo<DeskCardSlots>(
    () => ({
      headerEl: headerSlotEl,
      menuEl: menuSlotEl,
      popoverEl: popoverSlotEl,
      scale: safeScale,
      cardWidth: card.width,
      closeMenu,
      setTitleOverride,
      titleCut,
    }),
    [headerSlotEl, menuSlotEl, popoverSlotEl, safeScale, card.width, closeMenu, titleCut]
  );
  const menuAreaRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!menuOpen || !menuAreaRef.current) return;
    const btn = menuAreaRef.current.getBoundingClientRect();
    // The Desk view minus its toolbar, so the menu never slides under it.
    const bounds = measureDeskFreeArea(menuAreaRef.current);
    const below = bounds.bottom - btn.bottom - 12;
    const above = btn.top - bounds.top - 12;
    const up = below < 240 && above > below;
    // Screen px → card px: the card is drawn scaled by the Desk zoom.
    const room = Math.max(96, (up ? above : below) / safeScale);
    setMenuPlacement({ up, maxHeight: Math.round(room) });
  }, [menuOpen, safeScale]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuAreaRef.current?.contains(e.target as Node)) return;
      setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const measureBodyOverflow = (): number => {
    return measureCardBodyOverflowPx(bodyRef.current, card.height);
  };

  const triggerDoubleTap = (fromPointer: boolean) => {
    lastTapRef.current = null;
    if (fromPointer) {
      lastPointerDoubleTapTimeRef.current = Date.now();
    }
    onDoubleTap?.(card.id, measureBodyOverflow());
  };

  const recordTapDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_TAP_SELECTOR)) {
      tapDownRef.current = null;
      return;
    }
    tapDownRef.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
    };
  };

  const recordTapUp = (e: React.PointerEvent<HTMLElement>) => {
    const down = tapDownRef.current;
    tapDownRef.current = null;
    if (!down || down.pointerId !== e.pointerId) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    if (moved > PAN_THRESHOLD_PX) {
      lastTapRef.current = null;
      return;
    }
    const nowTap: DeskTapRecord = {
      time: Date.now(),
      x: e.clientX,
      y: e.clientY,
    };
    if (isDeskDoubleTap(lastTapRef.current, nowTap)) {
      triggerDoubleTap(true);
    } else {
      lastTapRef.current = nowTap;
    }
  };

  const handleCardDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_TAP_SELECTOR)) return;
    e.stopPropagation();
    if (Date.now() - lastPointerDoubleTapTimeRef.current < 120) {
      return;
    }
    triggerDoubleTap(false);
  };

  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const resizeRef = useRef<{
    pointerId: number;
    corner: DeskResizeCorner;
    startClientX: number;
    startClientY: number;
    originRect: { x: number; y: number; width: number; height: number };
  } | null>(null);

  const [activeGesture, setActiveGesture] = useState<'drag' | 'resize' | null>(null);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) {
      return;
    }
    e.stopPropagation();
    onBringToFront(card.id);
    recordTapDown(e);
    if (locked) {
      return;
    }
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: card.x,
      originY: card.y,
    };
    setActiveGesture('drag');
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic test events may not register active pointer IDs
    }
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const active = dragRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const worldDx = (e.clientX - active.startClientX) / safeScale;
    const worldDy = (e.clientY - active.startClientY) / safeScale;
    const nextX = snapToDeskGrid(active.originX + worldDx, gridSize, snapToGrid);
    const nextY = snapToDeskGrid(active.originY + worldDy, gridSize, snapToGrid);
    onMove(card.id, nextX, nextY);
  };

  const handleHeaderPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.type === 'pointerup') {
      recordTapUp(e);
    } else {
      tapDownRef.current = null;
    }
    const active = dragRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setActiveGesture(null);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic events
    }
  };

  const handleCornerPointerDown = (
    corner: DeskResizeCorner,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (locked) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    onBringToFront(card.id);
    resizeRef.current = {
      pointerId: e.pointerId,
      corner,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originRect: {
        x: card.x,
        y: card.y,
        width: card.width,
        height: card.height,
      },
    };
    setActiveGesture('resize');
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
  };

  const handleCornerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const active = resizeRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const worldDx = (e.clientX - active.startClientX) / safeScale;
    const worldDy = (e.clientY - active.startClientY) / safeScale;
    const nextRect = resizeDeskCardFromCorner(
      active.originRect,
      active.corner,
      worldDx,
      worldDy,
      snapToGrid,
      gridSize
    );
    onResize(card.id, nextRect);
  };

  const handleCornerPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const active = resizeRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    e.stopPropagation();
    resizeRef.current = null;
    setActiveGesture(null);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic events
    }
  };

  const isExpanded = !card.minimized && expandedHeight != null && expandedHeight > card.height;
  const effectiveHeight = card.minimized
    ? DESK_CARD_HEADER_HEIGHT
    : isExpanded
      ? expandedHeight
      : card.height;

  return (
    <div
      data-testid={`desk-card-${card.id}`}
      data-card-id={card.id}
      data-card-type={card.type}
      data-minimized={card.minimized ? 'true' : 'false'}
      data-expanded={isExpanded ? 'true' : 'false'}
      data-flagged={isMissingTarget ? 'true' : 'false'}
      data-layout-locked={locked ? 'true' : 'false'}
      onPointerDown={(e) => {
        e.stopPropagation();
        onBringToFront(card.id);
        recordTapDown(e);
      }}
      onPointerUp={(e) => {
        recordTapUp(e);
      }}
      onPointerCancel={() => {
        tapDownRef.current = null;
      }}
      onDoubleClick={handleCardDoubleClick}
      style={{
        position: 'absolute',
        left: `${card.x}px`,
        top: `${card.y}px`,
        width: `${card.width}px`,
        height: `${effectiveHeight}px`,
        zIndex: card.z,
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--panel)',
        border: isMissingTarget
          ? '2px solid var(--gold)'
          : activeGesture
            ? '2px solid var(--accent)'
            : '1px solid var(--line2)',
        borderRadius: '12px',
        boxShadow: '0 10px 28px rgba(0, 0, 0, 0.35)',
        overflow: 'visible',
        userSelect: 'none',
      }}
    >
      {/* Card Title Bar (Drag Handle): type dot, title, card's own slot, ⋯ menu, × */}
      <div
        data-testid={`desk-card-header-${card.id}`}
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerEnd}
        onPointerCancel={handleHeaderPointerEnd}
        style={{
          height: `${DESK_CARD_HEADER_HEIGHT}px`,
          minHeight: `${DESK_CARD_HEADER_HEIGHT}px`,
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          padding: '0 20px 0 14px',
          background: 'var(--p2)',
          borderBottom: card.minimized ? 'none' : '1px solid var(--line)',
          borderRadius: card.minimized ? '11px' : '11px 11px 0 0',
          cursor: locked ? 'default' : activeGesture === 'drag' ? 'grabbing' : 'grab',
          touchAction: 'none',
        }}
      >
        <span
          data-testid={`desk-card-dot-${card.id}`}
          data-dot-color={isMissingTarget ? 'gold' : CARD_TYPE_DOTS[card.type]}
          aria-hidden="true"
          style={{
            width: '9px',
            height: '9px',
            borderRadius: '50%',
            flexShrink: 0,
            background: `var(--${isMissingTarget ? 'gold' : CARD_TYPE_DOTS[card.type]})`,
          }}
        />
        <span
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            lineHeight: 1.15,
          }}
        >
          <span
            ref={titleRef}
            data-testid={`desk-card-title-${card.id}`}
            style={{
              fontSize: '14px',
              fontWeight: 700,
              color: 'var(--text)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {shownTitle}
          </span>
          {titleOverride?.subtitle && !card.minimized && (
            <span
              data-testid={`desk-card-subtitle-${card.id}`}
              style={{
                fontFamily: 'var(--mono)',
                fontSize: '11px',
                color: 'var(--muted)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {titleOverride.subtitle}
            </span>
          )}
        </span>
        {/* A minimized Scene card has no Follow button, so this tag shows its state. */}
        {card.followCurrentScene && card.minimized && (
          <span
            style={{
              fontFamily: 'var(--mono)',
              fontSize: '10px',
              fontWeight: 700,
              padding: '2px 5px',
              borderRadius: '4px',
              background: 'var(--tealBg)',
              color: 'var(--teal)',
              border: '1px solid var(--tealLine)',
              flexShrink: 0,
            }}
          >
            FOLLOW
          </span>
        )}

        {/* Slot: card bodies portal their own title-row controls here (DeskCardHeaderActions) */}
        <div
          ref={setHeaderSlotEl}
          data-testid={`desk-card-header-slot-${card.id}`}
          style={{ display: 'contents' }}
        />

        <div
          ref={menuAreaRef}
          style={{
            display: 'flex',
            alignItems: 'center',
            flexShrink: 0,
            position: 'relative',
            zIndex: 6,
          }}
        >
          <button
            type="button"
            data-testid={`desk-card-menu-btn-${card.id}`}
            aria-label="Card menu"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={(e) => {
              e.stopPropagation();
              onBringToFront(card.id);
              setMenuOpen((open) => !open);
            }}
            style={headerIconButtonStyle(menuOpen)}
          >
            ⋯
          </button>
          <button
            type="button"
            data-testid={`desk-card-close-${card.id}`}
            aria-label="Close card"
            onClick={(e) => {
              e.stopPropagation();
              onClose(card.id);
            }}
            style={{ ...headerIconButtonStyle(false), fontSize: '16px' }}
          >
            ×
          </button>

          {menuOpen && (
            <div
              role="menu"
              data-desk-card-menu="true"
              data-testid={`desk-card-menu-${card.id}`}
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                ...(menuPlacement.up
                  ? { bottom: 'calc(100% + 4px)' }
                  : { top: 'calc(100% + 4px)' }),
                right: 0,
                minWidth: '180px',
                maxHeight: `${menuPlacement.maxHeight}px`,
                overflowY: 'auto',
                touchAction: 'pan-y',
                display: 'flex',
                flexDirection: 'column',
                padding: '4px',
                borderRadius: '10px',
                background: 'var(--panel)',
                border: '1px solid var(--line2)',
                boxShadow: '0 10px 28px rgba(0, 0, 0, 0.35)',
                cursor: 'default',
              }}
            >
              <div
                data-testid={`desk-card-menu-type-${card.id}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 10px',
                  fontFamily: 'var(--mono)',
                  fontSize: '11px',
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: 'var(--muted)',
                }}
              >
                {CARD_TYPE_NAMES[card.type]}
              </div>
              <div
                ref={setMenuSlotEl}
                data-testid={`desk-card-menu-slot-${card.id}`}
                style={{ display: 'contents' }}
              />
              <button
                type="button"
                role="menuitem"
                data-testid={`desk-card-minimize-${card.id}`}
                aria-label={card.minimized ? 'Restore card' : 'Minimize card'}
                aria-pressed={card.minimized}
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  onBringToFront(card.id);
                  onToggleMinimize(card.id);
                }}
                style={deskCardMenuItemStyle}
              >
                {card.minimized ? 'Restore' : 'Minimize'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Card Body */}
      {!card.minimized && (
        <div
          ref={bodyRef}
          data-testid={`desk-card-body-${card.id}`}
          style={{
            flex: 1,
            minHeight: 0,
            overflow: 'auto',
            padding: '12px',
            borderRadius: '0 0 11px 11px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            userSelect: 'text',
            touchAction: 'manipulation',
          }}
        >
          {isMissingTarget ? (
            <div
              data-testid="desk-card-missing-flag"
              role="alert"
              style={{
                padding: '12px',
                borderRadius: '10px',
                background: 'var(--goldBg)',
                border: '1px solid var(--gold)',
                color: 'var(--text)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div
                style={{
                  fontFamily: 'var(--mono)',
                  fontSize: '11px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  color: 'var(--gold)',
                }}
              >
                Flagged · Missing Target Data
              </div>
              <div style={{ fontSize: '13px', color: 'var(--text)' }}>
                This card points to record{' '}
                <code style={{ fontFamily: 'var(--mono)' }}>
                  {card.targetId || 'unknown'}
                </code>
                , which is not loaded or was deleted.
              </div>
            </div>
          ) : (
            <DeskCardSlotsContext.Provider value={slots}>{children}</DeskCardSlotsContext.Provider>
          )}
        </div>
      )}

      {/* Pop-up layer: covers the card but is not cut off by the body, so a
          list can open above or past the card. Lets touches through except on
          what a body renders into it. */}
      {!card.minimized && (
        <div
          ref={setPopoverSlotEl}
          data-testid={`desk-card-popover-${card.id}`}
          data-desk-card-popover="true"
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 7 }}
        />
      )}

      {/* 4 Corner Resize Handles (44x44px touch targets) */}
      {!card.minimized &&
        !locked &&
        CORNERS.map((corner) => {
          const isTop = corner === 'nw' || corner === 'ne';
          const isLeft = corner === 'nw' || corner === 'sw';
          const cursor =
            corner === 'nw' || corner === 'se' ? 'nwse-resize' : 'nesw-resize';
          return (
            <div
              key={corner}
              data-testid={`desk-card-resize-${corner}-${card.id}`}
              aria-label={`Resize ${corner.toUpperCase()} corner`}
              onPointerDown={(e) => handleCornerPointerDown(corner, e)}
              onPointerMove={handleCornerPointerMove}
              onPointerUp={handleCornerPointerEnd}
              onPointerCancel={handleCornerPointerEnd}
              style={{
                position: 'absolute',
                width: '44px',
                height: '44px',
                ...(isTop ? { top: '-24px' } : { bottom: '-20px' }),
                ...(isLeft ? { left: '-24px' } : { right: '-24px' }),
                display: 'flex',
                alignItems: isTop ? 'center' : 'flex-end',
                justifyContent: isLeft ? 'center' : 'flex-end',
                padding: '10px',
                cursor,
                touchAction: 'none',
                zIndex: 4,
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: '10px',
                  height: '10px',
                  borderColor: 'var(--line2)',
                  borderStyle: 'solid',
                  borderTopWidth: isTop ? '2px' : 0,
                  borderBottomWidth: !isTop ? '2px' : 0,
                  borderLeftWidth: isLeft ? '2px' : 0,
                  borderRightWidth: !isLeft ? '2px' : 0,
                  borderRadius: '2px',
                  pointerEvents: 'none',
                }}
              />
            </div>
          );
        })}
    </div>
  );
};
