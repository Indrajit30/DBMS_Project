import test from "node:test";
import assert from "node:assert/strict";
import { canMove, cover, lotVerdict, lowStock, recommend, slowMoving, splitLots, statusFor, surplus, type Position } from "./rules.js";
import { serviceRegion } from "./settings.js";

const at = (warehouse_id: number, available: number, daily: number, inbound = 0): Position => ({ warehouse_id, available, inbound, ...cover(available, daily * 28, 100, 365) });
const A = at(1, 120, 2), B = at(2, 12, 6), C = at(3, 45, 3);

test("days of stock matches the illustrative example", () => {
  assert.deepEqual([A.days_cover, B.days_cover, C.days_cover], [60, 2, 15]);
  assert.deepEqual([lowStock(A), lowStock(B), lowStock(C)], [null, "critical", null]);
});
test("missing demand is stated, not turned into a number", () => {
  assert.equal(cover(10, 50, 50, 5).state, "insufficient_history");
  assert.equal(cover(10, 4, 2, 365).state, "insufficient_history");
  assert.equal(cover(10, 0, 0, 365).state, "no_recent_demand");
  assert.equal(lowStock(cover(0, 0, 0, 365)), null);
});
test("transfer limit is min(destination need, source surplus)", () => {
  const t = recommend([A, B, C], 2)!;
  assert.deepEqual([t.source_warehouse_id, t.destination_need, t.source_surplus, t.source_protection, t.quantity], [1, 84, 60, 60, 60]);
});
test("stock already on the way lowers the need", () => {
  assert.equal(recommend([A, at(2, 12, 6, 50)], 2)!.quantity, 34);
  assert.equal(recommend([A, at(2, 12, 6, 500)], 2), null);
});
test("surplus is never negative and unknown demand is never drained", () => {
  assert.equal(surplus(at(1, 10, 2)).surplus, 0);
  assert.equal(surplus({ warehouse_id: 1, available: 500, inbound: 0, ...cover(500, 4, 2, 365) }).surplus, 0);
  assert.equal(recommend([at(1, 10, 2), B], 2), null);
  for (let available = 0; available < 200; available++) for (const daily of [0, 1, 3, 9]) {
    const s = at(1, available, daily), t = recommend([s, B], 2);
    assert(surplus(s).surplus >= 0);
    if (t) assert(t.quantity > 0 && t.quantity <= t.source_surplus && t.quantity <= t.destination_need && available - t.quantity >= t.source_protection);
  }
});
test("lots are taken oldest first and never over-promised", () => {
  const lots = [{ lot_id: 1, lot_code: "a", available: 5 }, { lot_id: 2, lot_code: "b", available: 5 }];
  assert.deepEqual(splitLots(lots, 7)!.map((l) => l.quantity), [5, 2]);
  assert.equal(splitLots(lots, 11), null);
});
test("new stock with no sales is not slow stock", () => {
  assert.equal(slowMoving({ available: 5, oldest_received_days: 10, days_since_sale: null }), false);
  assert.equal(slowMoving({ available: 5, oldest_received_days: 200, days_since_sale: null }), true);
  assert.equal(slowMoving({ available: 5, oldest_received_days: 200, days_since_sale: 20 }), false);
});
test("lot signal needs a fair sample and never claims a defect", () => {
  const hit = lotVerdict({ delivered: 80, defects: 12, other_delivered: 400, other_defects: 8 });
  assert.equal(hit.verdict, "investigate"); assert.equal(hit.rate, 0.15); assert.equal(hit.other_rate, 0.02);
  assert.match(hit.reason, /not proof/);
  assert.equal(lotVerdict({ delivered: 22, defects: 10, other_delivered: 400, other_defects: 8 }).verdict, "low_sample");
  assert.equal(lotVerdict({ delivered: 80, defects: 12, other_delivered: 10, other_defects: 0 }).verdict, "no_comparison");
  assert.equal(lotVerdict({ delivered: 80, defects: 4, other_delivered: 400, other_defects: 0 }).verdict, "normal");
  assert.equal(lotVerdict({ delivered: 0, defects: 0, other_delivered: 0, other_defects: 0 }).verdict, "low_sample");
});
test("closed alerts cannot move and extra stages map to a shared status", () => {
  assert.equal(canMove("resolved", "open"), false);
  assert.equal(canMove("actioned", "resolved"), true);
  assert.equal(statusFor("actioned"), "acknowledged");
});
test("delivery states map to warehouse regions", () => {
  assert.deepEqual(["MA", "IL", "wa", "east", "Atlantis"].map(serviceRegion), ["east", "central", "west", "east", null]);
});
