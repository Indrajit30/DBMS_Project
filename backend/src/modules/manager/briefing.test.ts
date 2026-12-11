import test from "node:test";
import assert from "node:assert/strict";
import { createBriefingService } from "./briefing.js";
import type { OperationsSnapshot } from "../../shared/operations.js";
const snapshot: OperationsSnapshot = {
  as_of: "2026-12-08T12:00:00Z",
  window_days: 30,
  waiting_orders: 4,
  delayed_orders: 2,
  open_returns: 1,
  transfers_in_transit: 3,
  exceptions: [
    {
      kind: "order",
      id: 123,
      label: "Delay",
      detail: "Do not send this",
      warehouse_id: 1,
      warehouse_name: "Private context",
    },
  ],
};
test("briefing works without a key and makes no provider request", async () => {
  const result = await createBriefingService({
    fetcher: async () => {
      throw Error("must not call");
    },
  })(snapshot);
  assert.equal(result.source, "rules");
  assert.match(result.text, /4 orders/);
  assert.match(result.text, /2 orders meet/);
});
test("Gemini receives aggregate data only and concurrent requests share a cached call", async () => {
  let calls = 0;
  const brief = createBriefingService({
    apiKey: "test-only",
    fetcher: async (_url, init) => {
      calls++;
      const body = String(init?.body);
      assert(!body.includes("Private context"));
      assert(!body.includes("123"));
      assert(!body.includes("Do not send this"));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: { parts: [{ text: "Review the overdue orders." }] },
            },
          ],
        }),
      );
    },
  });
  const values = await Promise.all([brief(snapshot), brief(snapshot)]);
  assert.equal(calls, 1);
  assert.equal(values[0].source, "gemini");
  await brief(snapshot);
  assert.equal(calls, 1);
});
test("quota failures fall back and do not trigger repeated paid calls", async () => {
  let calls = 0;
  const brief = createBriefingService({
    apiKey: "test-only",
    fetcher: async () => {
      calls++;
      return new Response("", { status: 429 });
    },
  });
  assert.equal((await brief(snapshot)).source, "rules");
  assert.equal((await brief(snapshot)).source, "rules");
  assert.equal(calls, 1);
});
test("truncated AI responses never appear as a completed briefing", async () => {
  const brief = createBriefingService({
    apiKey: "test-only",
    fetcher: async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "MAX_TOKENS",
              content: { parts: [{ text: "An unfinished" }] },
            },
          ],
        }),
      ),
  });
  assert.equal((await brief(snapshot)).source, "rules");
});
