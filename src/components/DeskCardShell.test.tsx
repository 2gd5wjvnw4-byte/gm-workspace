import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  DeskCardHeaderActions,
  DeskCardMenuItem,
  DeskCardMenuNote,
  DeskCardShell,
  useDeskCardTitle,
  useDeskCardTitleCut,
  useDeskCardWidth,
} from './DeskCardShell';

const TitleFromBody = () => {
  useDeskCardTitle('Mira Voss', 'PC · image');
  return <span data-testid="width">{useDeskCardWidth()}</span>;
};
import type { DeskCardRecord } from '../storage/types';

const baseCard = {
  id: 'c1',
  type: 'tracker',
  title: 'Crew Stress',
  x: 0,
  y: 0,
  width: 280,
  height: 180,
  z: 1,
  minimized: false,
} as DeskCardRecord;

const renderShell = (card: DeskCardRecord, isMissingTarget = false, children?: React.ReactNode) => {
  const handlers = {
    onBringToFront: vi.fn(),
    onMove: vi.fn(),
    onResize: vi.fn(),
    onToggleMinimize: vi.fn(),
    onClose: vi.fn(),
  };
  render(
    <DeskCardShell
      card={card}
      scale={1}
      snapToGrid={false}
      isMissingTarget={isMissingTarget}
      {...handlers}
    >
      {children}
    </DeskCardShell>
  );
  return handlers;
};

describe('DeskCardShell title row', () => {
  it('shows a type dot instead of a word badge, and a body can add controls to the row', () => {
    renderShell(
      baseCard,
      false,
      <DeskCardHeaderActions>
        <button type="button" data-testid="slot-btn">+</button>
      </DeskCardHeaderActions>
    );
    expect(screen.getByTestId('desk-card-dot-c1')).toHaveAttribute('data-dot-color', 'gold');
    expect(screen.queryByText('TRACKER')).not.toBeInTheDocument();
    const header = screen.getByTestId('desk-card-header-c1');
    expect(header).toContainElement(screen.getByTestId('slot-btn'));
    expect(screen.getByTestId('desk-card-header-slot-c1')).toContainElement(
      screen.getByTestId('slot-btn')
    );
  });

  it('⋯ menu names the type, minimizes, and closes on outside tap or Escape', () => {
    const h = renderShell(baseCard);
    fireEvent.click(screen.getByTestId('desk-card-menu-btn-c1'));
    expect(screen.getByTestId('desk-card-menu-type-c1')).toHaveTextContent('Tracker');
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('desk-card-menu-c1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('desk-card-menu-btn-c1'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('desk-card-menu-c1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('desk-card-menu-btn-c1'));
    fireEvent.click(screen.getByTestId('desk-card-minimize-c1'));
    expect(h.onToggleMinimize).toHaveBeenCalledWith('c1');
    expect(screen.queryByTestId('desk-card-menu-c1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('desk-card-close-c1'));
    expect(h.onClose).toHaveBeenCalledWith('c1');
  });

  it('flags a missing target with a gold dot and the warning', () => {
    renderShell({ ...baseCard, type: 'scene' }, true);
    expect(screen.getByTestId('desk-card-dot-c1')).toHaveAttribute('data-dot-color', 'gold');
    expect(screen.getByTestId('desk-card-missing-flag')).toBeInTheDocument();
  });

  it('a body can set the title and subtitle, read the card width, and add ⋯ menu rows', () => {
    const onSelect = vi.fn();
    renderShell(
      baseCard,
      false,
      <>
        <TitleFromBody />
        <DeskCardMenuNote testId="file-note">mira.png</DeskCardMenuNote>
        <DeskCardMenuItem testId="del-item" danger onSelect={onSelect}>
          Delete sheet
        </DeskCardMenuItem>
      </>
    );
    expect(screen.getByTestId('desk-card-title-c1')).toHaveTextContent('Mira Voss');
    expect(screen.getByTestId('desk-card-subtitle-c1')).toHaveTextContent('PC · image');
    expect(screen.getByTestId('width')).toHaveTextContent('280');
    // the title stays inside the draggable header
    expect(screen.getByTestId('desk-card-header-c1')).toContainElement(
      screen.getByTestId('desk-card-title-c1')
    );
    expect(screen.queryByTestId('del-item')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('desk-card-menu-btn-c1'));
    const menu = screen.getByTestId('desk-card-menu-c1');
    expect(menu).toContainElement(screen.getByTestId('file-note'));
    expect(menu).toContainElement(screen.getByTestId('del-item'));
    fireEvent.click(screen.getByTestId('del-item'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('desk-card-menu-c1')).not.toBeInTheDocument();
  });

  it('outside a Desk card, header controls render in place', () => {
    render(
      <DeskCardHeaderActions>
        <button type="button" data-testid="inline-btn">Go</button>
      </DeskCardHeaderActions>
    );
    expect(screen.getByTestId('inline-btn')).toBeInTheDocument();
  });
});

describe('DeskCardShell title cut signal', () => {
  const CutProbe = () => <span data-testid="cut">{String(useDeskCardTitleCut())}</span>;
  const setWidths = (scroll: number, client: number) => {
    const restore = [
      Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth'),
      Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth'),
    ];
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => scroll });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => client });
    return () => {
      Object.defineProperty(HTMLElement.prototype, 'scrollWidth', restore[0] ?? { configurable: true, value: 0 });
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', restore[1] ?? { configurable: true, value: 0 });
    };
  };

  it('tells the body when the title row cuts the title short', () => {
    const restore = setWidths(484, 253);
    try {
      renderShell(baseCard, false, <CutProbe />);
      expect(screen.getByTestId('cut')).toHaveTextContent('true');
    } finally {
      restore();
    }
  });

  it('says false when the title fits', () => {
    const restore = setWidths(150, 253);
    try {
      renderShell(baseCard, false, <CutProbe />);
      expect(screen.getByTestId('cut')).toHaveTextContent('false');
    } finally {
      restore();
    }
  });
});
