import type {
  OperationsBriefing,
  OperationsSnapshot,
} from "../../shared/operations.js";

export function createBriefingService(
  options: {
    apiKey?: string;
    model?: string;
    fetcher?: typeof fetch;
    now?: () => number;
  } = {},
) {
  let cache: { key: string; at: number; value: OperationsBriefing } | undefined;
  let inFlight:
    | { key: string; promise: Promise<OperationsBriefing> }
    | undefined;
  let lastAttempt = -Infinity;
  const clock = options.now ?? Date.now;
  return async (snapshot: OperationsSnapshot): Promise<OperationsBriefing> => {
    const metrics = {
      window_days: snapshot.window_days,
      waiting_orders: snapshot.waiting_orders,
      delayed_orders: snapshot.delayed_orders,
      open_returns: snapshot.open_returns,
      transfers_in_transit: snapshot.transfers_in_transit,
    };
    const key = JSON.stringify(metrics);
    const fallback = (note: string): OperationsBriefing => ({
      source: "rules",
      generated_at: new Date(clock()).toISOString(),
      snapshot_at: snapshot.as_of,
      text: `${metrics.waiting_orders} orders have unshipped reservations in the last ${metrics.window_days} days. ${metrics.delayed_orders} orders meet the overdue review rule. ${metrics.open_returns} returns need processing, and ${metrics.transfers_in_transit} transfers await receipt. Review overdue fulfillment first, then return inspections and incoming transfers. Confirm physical receipt before releasing stock.`,
      note,
    });
    if (!options.apiKey)
      return fallback("Factual summary · Gemini is not configured.");
    if (cache?.key === key && clock() - cache.at < 300_000) return cache.value;
    if (inFlight?.key === key) return inFlight.promise;
    if (clock() - lastAttempt < 60_000)
      return fallback(
        "Factual summary · AI request limit reached; try again after one minute.",
      );
    lastAttempt = clock();
    const promise = (async () => {
      try {
        const response = await (options.fetcher ?? fetch)(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model ?? "gemini-2.5-flash")}:generateContent`,
          {
            method: "POST",
            signal: AbortSignal.timeout(10_000),
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": options.apiKey!,
            },
            body: JSON.stringify({
              systemInstruction: {
                parts: [
                  {
                    text: "Write a short plain-text operations briefing, at most 100 words, using only the supplied aggregate facts. Say these are review signals. Suggest reviewing overdue fulfillment, return inspection and transfer receipt as appropriate. Do not invent causes, promises, inventory quantities, revenue or forecasts. Do not claim to have taken actions. No tools, links or markdown. This is a simulated retail application.",
                  },
                ],
              },
              contents: [
                { role: "user", parts: [{ text: JSON.stringify(metrics) }] },
              ],
              generationConfig: { temperature: 0.2, maxOutputTokens: 1024 },
            }),
          },
        );
        if (!response.ok) throw Error("Provider unavailable");
        const body = await response.json();
        const candidate = body.candidates?.[0];
        const text = candidate?.content?.parts
          ?.filter((p: { thought?: boolean }) => !p.thought)
          .map((p: { text?: string }) => p.text ?? "")
          .join("")
          .trim();
        if (candidate?.finishReason !== "STOP" || !text || text.length > 3000)
          throw Error("Incomplete response");
        const value: OperationsBriefing = {
          source: "gemini",
          generated_at: new Date(clock()).toISOString(),
          snapshot_at: snapshot.as_of,
          text,
          note: "AI-generated interpretation · Verify against the task counts and exceptions. No actions were taken.",
        };
        cache = { key, at: clock(), value };
        return value;
      } catch {
        return fallback(
          "Factual summary · Gemini is unavailable or its quota was reached.",
        );
      }
    })();
    inFlight = { key, promise };
    try {
      return await promise;
    } finally {
      if (inFlight?.promise === promise) inFlight = undefined;
    }
  };
}
