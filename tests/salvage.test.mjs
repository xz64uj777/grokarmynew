import test from "node:test";
import assert from "node:assert/strict";
import { BARGE, SPANS, canUnload, distanceToBarge, distanceToSpan, salvageSlot } from "../src/missions/portBlackout/salvage.ts";

test("all four detached bridge sections are objectives", () => {
  assert.equal(SPANS.length, 4);
  assert.ok(SPANS.some(s => s.x === 8 && s.z === 1));
  for (const s of SPANS) assert.equal(distanceToSpan(s.x, s.z, s.x, s.z, s.rot, s.w, s.d), 0);
});
test("pickup measures distance from the rotated span edges", () => {
  assert.ok(distanceToSpan(0, 3.5, 0, 0, Math.PI / 2, 8, 2) < 1e-8);
  assert.ok(distanceToSpan(5, 0, 0, 0, Math.PI / 2, 8, 2) > 3.9);
});
test("unload accepts the barge and its approach, not the channel or distant quay", () => {
  assert.equal(distanceToBarge(BARGE.x, BARGE.z), 0);
  assert.equal(canUnload(11, -22), true);
  assert.equal(canUnload(8, 1), false);
  assert.equal(canUnload(35, -22), false);
  assert.equal(canUnload(18, -35), false);
});
test("four distinct slots fit all bridge pieces on the deck", () => {
  const slots = SPANS.map((_, i) => salvageSlot(i));
  for (const slot of slots) {
    assert.ok(Math.abs(slot.x - BARGE.x) + Math.max(...SPANS.map(s => s.d)) / 2 <= BARGE.halfWidth);
    assert.ok(Math.max(...SPANS.map(s => s.w)) / 2 <= BARGE.halfLength);
  }
  for (let i = 1; i < slots.length; i++) assert.ok(slots[i].x - slots[i-1].x >= 2.2);
});
