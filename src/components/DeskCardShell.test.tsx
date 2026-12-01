import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DeskCardHeaderActions, DeskCardShell } from './DeskCardShell';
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
});
