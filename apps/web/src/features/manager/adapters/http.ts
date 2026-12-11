import type { ManagerApi, Session } from "../types";

// The token stays in memory only, like the other portals.
let token = "";
// One key per distinct action, kept until it succeeds, so a retry cannot run the action twice.
const keys = new Map<string, string>();

async function call<T>(path: string, body?: unknown): Promise<T> {
  const operation = path + JSON.stringify(body ?? null);
  if (body !== undefined && !keys.has(operation))
    keys.set(operation, crypto.randomUUID());
  const response = await fetch(`/api/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined
        ? {}
        : {
            "Content-Type": "application/json",
            "Idempotency-Key": keys.get(operation)!,
          }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    // A 4xx answer is final, so the next attempt is a new action. Keep the key on 5xx.
    if (response.status < 500) keys.delete(operation);
    throw new Error(
      json?.error?.message ?? `Request failed (${response.status})`,
    );
  }
  keys.delete(operation);
  return json as T;
}
const data = async <T>(path: string, body?: unknown) =>
  (await call<{ data: T }>(path, body)).data;

export const httpApi: ManagerApi = {
  illustrative: false,
  async login(email, password): Promise<Session> {
    const result = await call<{ access_token: string; user: { role: string } }>(
      "auth/login",
      { email, password },
    );
    if (result.user.role !== "manager")
      throw new Error("This portal is for managers only.");
    token = result.access_token;
    return { token, email };
  },
  purchases: () => data("manager/purchases"),
  submitPurchase: (input) => data("manager/purchases", input),
  operations: () => data("manager/operations"),
  briefing: () => data("manager/briefing", {}),
  overview: () => data("manager/overview"),
  scan: () => data("manager/scan", {}),
  alerts: ({ type, active }) =>
    data(
      `manager/alerts?limit=100${type ? `&type=${type}` : ""}${active ? "&active=true" : ""}`,
    ),
  alert: (id) => data(`manager/alerts/${id}`),
  managers: () => data("manager/managers"),
  act: (id, action, body) => data(`manager/alerts/${id}/${action}`, body),
  approve: (id, quantity, note) =>
    data(`manager/transfers/${id}/approve`, { quantity, note }),
  reject: (id, reason) => data(`manager/transfers/${id}/reject`, { reason }),
  transfers: () => data("manager/transfers"),
  lots: () => data("manager/quality/lots"),
  lot: (id) => data(`manager/quality/lots/${id}`),
  quarantine: (id, reason) =>
    data(`manager/quality/lots/${id}/quarantine`, {
      reason,
      evidence_reviewed: true,
    }),
  reallocate: (id, reason) =>
    data(`manager/quality/lots/${id}/reallocate`, { reason }),
  release: (id, reason) =>
    data(`manager/quality/lots/${id}/release`, { reason }),
  audit: () => data("manager/audit"),
};
