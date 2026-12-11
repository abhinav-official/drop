import { describe, expect, it } from 'vitest';
import {
  ANIMATE_MS,
  animatedValueAt,
  easeOutCubic,
} from '../src/screens/Home/components/AnimatedNumber';

describe('animated number easing', () => {
  it('stands inside the 300-500ms window', () => {
    expect(ANIMATE_MS).toBeGreaterThanOrEqual(300);
    expect(ANIMATE_MS).toBeLessThanOrEqual(500);
  });

  it('ease-out starts fast and lands soft', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
    expect(easeOutCubic(-1)).toBe(0);
    expect(easeOutCubic(2)).toBe(1);
  });

  it('value stands exact at both ends, between them in the middle', () => {
    expect(animatedValueAt(10, 20, 0)).toBe(10);
    expect(animatedValueAt(10, 20, 1)).toBe(20);
    const mid = animatedValueAt(10, 20, 0.5);
    expect(mid).toBeGreaterThan(10);
    expect(mid).toBeLessThan(20);
    // Downward moves (ETA falling) ease the same way.
    expect(animatedValueAt(233, 200, 1)).toBe(200);
    expect(animatedValueAt(233, 200, 0.5)).toBeLessThan(233);
    expect(animatedValueAt(233, 200, 0.5)).toBeGreaterThan(200);
  });
});
