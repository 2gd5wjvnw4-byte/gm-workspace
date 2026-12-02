import { describe, expect, it } from 'vitest';
import { trackerFill } from './DeskTrackerCardBody';

describe('trackerFill', () => {
  it('maps the value onto 0–1 and clamps out-of-range values', () => {
    expect(trackerFill(2, 0, 20)).toBe(0.1);
    expect(trackerFill(-5, 0, 20)).toBe(0);
    expect(trackerFill(30, 0, 20)).toBe(1);
  });
  it('treats a tracker with no range as full', () => {
    expect(trackerFill(3, 3, 3)).toBe(1);
  });
});
