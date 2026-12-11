import test from "node:test";
import assert from "node:assert/strict";
import { shippingEstimate, estimatedArrival } from "./fulfillment.js";
test("regional estimates recognize state codes, expedite and unknown destinations", () => {
  assert.equal(shippingEstimate("east", "NJ", "standard").transit_days, 2);
  assert.equal(shippingEstimate("east", "CA", "standard").transit_days, 4);
  assert.equal(shippingEstimate("east", "CA", "expedited").transit_days, 3);
  assert.equal(
    shippingEstimate("east", "unrecognized", "standard").regional_match,
    false,
  );
  assert.equal(
    estimatedArrival("2026-12-08T15:00:00Z", 3),
    "2026-12-11T15:00:00.000Z",
  );
});
