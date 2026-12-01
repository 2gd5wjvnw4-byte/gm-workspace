import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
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
import type { DeskCardRecord } from '../storage/types';

const INTERACTIVE_TAP_SELECTOR =
  'button, input, select, textarea, a, label, [role="button"], [data-desk-card-menu], [role="switch"], [role="checkbox"], [contenteditable="true"], [data-testid^="desk-card-resize-"], [data-testid="node-map-canvas"]';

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
// card's title row. A portal keeps the controls owned by the body (its state,
// its handlers) while they show up in the shell's row.
const DeskCardHeaderSlotContext = createContext<HTMLElement | null>(null);

export const DeskCardHeaderActions: React.FC<{ children?: React.ReactNode }> = ({
  children,
}) => {
  const slotEl = useContext(DeskCardHeaderSlotContext);
  return slotEl ? createPortal(children, slotEl) : null;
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
  const [menuOpen, setMenuOpen] = useState(false);
  const menuAreaRef = useRef<HTMLDivElement | null>(null);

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
          gap: '8px',
          padding: '0 4px 0 14px',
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
          data-testid={`desk-card-title-${card.id}`}
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: '14px',
            fontWeight: 700,
            color: 'var(--text)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {card.title}
        </span>
        {card.followCurrentScene && (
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
          style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}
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
                top: 'calc(100% + 4px)',
                right: 0,
                minWidth: '180px',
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
                style={{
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
                }}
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
            <DeskCardHeaderSlotContext.Provider value={headerSlotEl}>
              {children}
            </DeskCardHeaderSlotContext.Provider>
          )}
        </div>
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
