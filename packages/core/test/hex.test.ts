import { describe, expect, it } from 'vitest';
import { cellKey, hexCorners, hexDistance, hexToWorld, inZoneBounds, parseCellKey, zoneCells, ZONE_HEX_RADIUS } from '../src/hex';

describe('hex', () => {
  it('computes axial distance', () => {
    expect(hexDistance({ q: 0, r: 0 }, { q: 0, r: 0 })).toBe(0);
    expect(hexDistance({ q: 0, r: 0 }, { q: 1, r: 0 })).toBe(1);
    expect(hexDistance({ q: 0, r: 0 }, { q: -2, r: 3 })).toBe(3);
    expect(hexDistance({ q: 2, r: -1 }, { q: -1, r: 2 })).toBe(3);
  });

  it('bounds cells within radius', () => {
    expect(inZoneBounds({ q: 0, r: 0 })).toBe(true);
    expect(inZoneBounds({ q: ZONE_HEX_RADIUS, r: 0 })).toBe(true);
    expect(inZoneBounds({ q: ZONE_HEX_RADIUS + 1, r: 0 })).toBe(false);
  });

  it('generates the expected cell count (3r^2+3r+1)', () => {
    const r = 4;
    expect(zoneCells(r).length).toBe(3 * r * r + 3 * r + 1);
    expect(zoneCells(ZONE_HEX_RADIUS).length).toBe(3 * ZONE_HEX_RADIUS ** 2 + 3 * ZONE_HEX_RADIUS + 1);
  });

  it('maps to world meters consistently (flat-top)', () => {
    const [x, y] = hexToWorld({ q: 1, r: 0 });
    expect(x).toBeCloseTo(180, 6);
    expect(y).toBeCloseTo(120 * Math.sqrt(3) * 0.5, 6);
    const [x0, y0] = hexToWorld({ q: 0, r: 1 });
    expect(x0).toBeCloseTo(0, 6);
    expect(y0).toBeCloseTo(120 * Math.sqrt(3), 6);
    const corners = hexCorners({ q: 0, r: 0 });
    expect(corners.length).toBe(6);
  });

  it('round-trips cell keys', () => {
    const coord = { q: -3, r: 5 };
    expect(parseCellKey(cellKey(coord))).toEqual(coord);
    expect(parseCellKey('bad')).toBeNull();
  });
});
