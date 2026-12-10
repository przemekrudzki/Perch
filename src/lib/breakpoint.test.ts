import { describe, expect, it } from 'vitest';
import { clampTooltipLeft, getViewportTier } from './breakpoint';

describe('getViewportTier', () => {
  it('classifies mobile widths up to 639px', () => {
    expect(getViewportTier(320)).toBe('mobile');
    expect(getViewportTier(390)).toBe('mobile');
    expect(getViewportTier(639)).toBe('mobile');
  });

  it('classifies tablet widths from 640px to 1023px', () => {
    expect(getViewportTier(640)).toBe('tablet');
    expect(getViewportTier(768)).toBe('tablet');
    expect(getViewportTier(1023)).toBe('tablet');
  });

  it('classifies desktop widths from 1024px upward', () => {
    expect(getViewportTier(1024)).toBe('desktop');
    expect(getViewportTier(1440)).toBe('desktop');
  });
});

describe('clampTooltipLeft', () => {
  it('keeps centered tooltips unchanged when inside viewport bounds', () => {
    expect(clampTooltipLeft(500, 280, 1000, 12)).toBe(500);
  });

  it('clamps tooltips near the left edge', () => {
    expect(clampTooltipLeft(40, 280, 1000, 12)).toBe(152);
  });

  it('clamps tooltips near the right edge', () => {
    expect(clampTooltipLeft(980, 280, 1000, 12)).toBe(848);
  });

  it('centers tooltips when viewport is narrower than tooltip plus margins', () => {
    expect(clampTooltipLeft(40, 280, 290, 12)).toBe(145);
  });
});
