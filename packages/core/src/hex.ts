/**
 * Flat-top hex grid math for LITHOPOLIS turf claiming.
 * Axial coordinates (q, r); cell size in meters relative to a district center.
 */

export const HEX_SIZE = 120; // meters, center to corner
export const ZONE_HEX_RADIUS = 9; // playable radius in cells from district center

export interface HexCoord {
  q: number;
  r: number;
}

export function hexDistance(a: HexCoord, b: HexCoord): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dq + dr) + Math.abs(dr)) / 2;
}

export function inZoneBounds(coord: HexCoord, radius: number = ZONE_HEX_RADIUS): boolean {
  return hexDistance(coord, { q: 0, r: 0 }) <= radius;
}

/** Flat-top axial -> world meters (x east, y north). */
export function hexToWorld(coord: HexCoord, size: number = HEX_SIZE): [number, number] {
  const x = size * 1.5 * coord.q;
  const y = size * Math.sqrt(3) * (coord.r + coord.q / 2);
  return [x, y];
}

/** Six corners of a flat-top hex, in world meters. */
export function hexCorners(coord: HexCoord, size: number = HEX_SIZE): [number, number][] {
  const [cx, cy] = hexToWorld(coord, size);
  const corners: [number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i);
    corners.push([cx + size * Math.cos(angle), cy + size * Math.sin(angle)]);
  }
  return corners;
}

/** All cells within radius (inclusive), ordered by distance then q. */
export function zoneCells(radius: number = ZONE_HEX_RADIUS): HexCoord[] {
  const cells: HexCoord[] = [];
  for (let q = -radius; q <= radius; q++) {
    const r1 = Math.max(-radius, -q - radius);
    const r2 = Math.min(radius, -q + radius);
    for (let r = r1; r <= r2; r++) cells.push({ q, r });
  }
  return cells;
}

export function cellKey(coord: HexCoord): string {
  return `${coord.q},${coord.r}`;
}

export function parseCellKey(key: string): HexCoord | null {
  const parts = key.split(',');
  if (parts.length !== 2) return null;
  const q = Number.parseInt(parts[0] as string, 10);
  const r = Number.parseInt(parts[1] as string, 10);
  if (Number.isNaN(q) || Number.isNaN(r)) return null;
  return { q, r };
}
