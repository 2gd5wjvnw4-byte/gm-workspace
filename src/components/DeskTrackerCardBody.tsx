import React, { useState } from 'react';
import { playTactileClick } from '../lib/sound';
import type { DeskCardRecord } from '../storage/types';
import { useCampaignStore } from '../store/campaignStore';
import {
  DeskCardHeaderActions,
  DeskCardPickerButton,
  deskPopoverListStyle,
  deskPopoverOptionStyle,
  useDeskCardPopoverList,
  useDeskCardTitle,
} from './DeskCardShell';

export interface DeskTrackerCardBodyProps {
  card: DeskCardRecord;
  onSelectTracker: (trackerId: string, title: string) => void;
}

/** How full the bar is, 0–1. A tracker whose min equals its max reads as full. */
export const trackerFill = (value: number, min: number, max: number): number => {
  if (!(max > min)) return 1;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
};

const stepButtonStyle = (disabled: boolean): React.CSSProperties => ({
  width: '44px',
  height: '44px',
  borderRadius: '8px',
  border: '1px solid var(--line)',
  background: 'var(--p2)',
  color: disabled ? 'var(--faint)' : 'var(--text)',
  fontSize: '20px',
  fontWeight: 700,
  cursor: disabled ? 'not-allowed' : 'pointer',
  flexShrink: 0,
});

export const DeskTrackerCardBody: React.FC<DeskTrackerCardBodyProps> = ({
  card,
  onSelectTracker,
}) => {
  const { merged, live, adjustTrackerValue } = useCampaignStore();
  const trackers = merged.trackers;
  const activeTracker =
    trackers.find((t) => t.id === card.targetId) ?? trackers[0] ?? null;

  // Look A (Hairline): the tracker's name is the card's title, and with more
  // than one tracker a ▾ in the title row opens the list of trackers.
  useDeskCardTitle(activeTracker?.label ?? null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerList = useDeskCardPopoverList({
    open: pickerOpen,
    cardId: card.id,
    cardWidth: card.width,
    onClose: () => setPickerOpen(false),
  });

  if (!activeTracker) {
    return (
      <div
        data-testid={`desk-tracker-empty-${card.id}`}
        style={{
          padding: '12px',
          borderRadius: '10px',
          background: 'var(--p2)',
          border: '1px dashed var(--line2)',
          color: 'var(--muted)',
          fontSize: '13px',
          textAlign: 'center',
        }}
      >
        No trackers in this campaign.
      </div>
    );
  }

  const value = live?.trackerValues?.[activeTracker.id] ?? activeTracker.start;
  const min = activeTracker.min;
  const max = activeTracker.max;
  const fill = trackerFill(value, min, max);

  const handleStep = (delta: number) => {
    playTactileClick();
    adjustTrackerValue(activeTracker.id, delta, min, max);
  };

  return (
    <div
      data-testid={`desk-tracker-body-${card.id}`}
      style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
    >
      {trackers.length > 1 && (
        <DeskCardHeaderActions>
          <div
            ref={pickerList.triggerRef}
            style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}
          >
            <DeskCardPickerButton
              open={pickerOpen}
              testId={`desk-tracker-picker-btn-${card.id}`}
              label="Select tracker"
              onToggle={() => {
                playTactileClick();
                setPickerOpen((v) => !v);
              }}
            />
          </div>
        </DeskCardHeaderActions>
      )}

      {trackers.length > 1 && pickerOpen && pickerList.ready && pickerList.wrap(
        <div
          ref={pickerList.listRef}
          data-testid={`desk-tracker-picker-menu-${card.id}`}
          role="listbox"
          aria-label="Tracker options"
          style={{ ...deskPopoverListStyle, ...pickerList.positionStyle }}
        >
          {trackers.map((t) => {
            const isSelected = t.id === activeTracker.id;
            return (
              <button
                key={t.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-testid={`desk-tracker-picker-option-${card.id}-${t.id}`}
                onClick={() => {
                  playTactileClick();
                  onSelectTracker(t.id, t.label);
                  setPickerOpen(false);
                }}
                style={deskPopoverOptionStyle(isSelected)}
              >
                <span
                  style={{
                    flex: 1,
                    fontSize: '13px',
                    fontWeight: isSelected ? 700 : 500,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {t.label}
                </span>
                <span
                  className="gm-tabular"
                  style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--muted)' }}
                >
                  {live?.trackerValues?.[t.id] ?? t.start}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <button
          type="button"
          data-testid={`desk-tracker-dec-${card.id}`}
          aria-label={`Decrease ${activeTracker.label}`}
          disabled={value <= min}
          onClick={() => handleStep(-1)}
          style={stepButtonStyle(value <= min)}
        >
          −
        </button>
        <span
          data-testid={`desk-tracker-value-${card.id}`}
          className="gm-tabular"
          aria-live="polite"
          style={{
            fontFamily: 'var(--mono)',
            fontSize: '30px',
            fontWeight: 600,
            color: 'var(--accent)',
            lineHeight: 1.1,
          }}
        >
          {value}
        </span>
        <button
          type="button"
          data-testid={`desk-tracker-inc-${card.id}`}
          aria-label={`Increase ${activeTracker.label}`}
          disabled={value >= max}
          onClick={() => handleStep(1)}
          style={stepButtonStyle(value >= max)}
        >
          +
        </button>
      </div>

      <div>
        <div
          data-testid={`desk-tracker-bar-${card.id}`}
          role="meter"
          aria-label={activeTracker.label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          style={{
            height: '4px',
            borderRadius: '2px',
            background: 'var(--line)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${Math.round(fill * 100)}%`,
              height: '100%',
              background: 'var(--accent)',
              borderRadius: '2px',
            }}
          />
        </div>
        <div
          data-testid={`desk-tracker-range-${card.id}`}
          className="gm-tabular"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            marginTop: '4px',
            fontFamily: 'var(--mono)',
            fontSize: '12px',
            color: 'var(--muted)',
          }}
        >
          <span>{min}</span>
          <span>{max}</span>
        </div>
      </div>
    </div>
  );
};
