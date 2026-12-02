/** Shared salvage geometry: one source of truth for the mission and regression tests. */
export const BARGE = { x: 18, z: -22, halfWidth: 5, halfLength: 8, deckY: 1.18 } as const;
export const SPANS = [
  { x: 1, z: 0.5, rot: 0.3, w: 8, h: 1.3, d: 2.2 },
  { x: -3, z: 6, rot: -0.7, w: 6.5, h: 1.1, d: 1.8 },
  { x: 3.5, z: -6, rot: 1.1, w: 7.2, h: 1.2, d: 2 },
  { x: 8, z: 1, rot: 0.4, w: 6, h: 0.7, d: 2.2 },
] as const;

export function distanceToSpan(x: number, z: number, centerX: number, centerZ: number, yaw: number, width: number, depth: number): number {
  const dx = x - centerX;
  const dz = z - centerZ;
  const localX = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
  const localZ = Math.sin(yaw) * dx + Math.cos(yaw) * dz;
  return Math.hypot(Math.max(0, Math.abs(localX) - width / 2), Math.max(0, Math.abs(localZ) - depth / 2));
}

export function distanceToBarge(x: number, z: number): number {
  return Math.hypot(Math.max(0, Math.abs(x - BARGE.x) - BARGE.halfWidth), Math.max(0, Math.abs(z - BARGE.z) - BARGE.halfLength));
}

export function canUnload(x: number, z: number): boolean {
  return distanceToBarge(x, z) <= 2.5;
}

export function salvageSlot(index: number) {
  return { x: BARGE.x - 3.45 + index * 2.3, z: BARGE.z, yaw: Math.PI / 2 };
}
