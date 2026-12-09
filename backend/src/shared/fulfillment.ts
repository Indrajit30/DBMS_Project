// Explicit fictional routing policy for the course demo. These are calendar-day
// estimates and illustrative costs, not carrier quotes or delivery promises.
const regions: Record<string, string> = {
  ny: "east",
  nj: "east",
  ma: "east",
  pa: "east",
  va: "east",
  fl: "east",
  ga: "east",
  nc: "east",
  sc: "east",
  ct: "east",
  md: "east",
  de: "east",
  me: "east",
  nh: "east",
  ri: "east",
  vt: "east",
  dc: "east",
  ca: "west",
  wa: "west",
  or: "west",
  nv: "west",
  az: "west",
  co: "west",
  ut: "west",
  id: "west",
  mt: "west",
  wy: "west",
  nm: "west",
  ak: "west",
  hi: "west",
  il: "central",
  tx: "central",
  oh: "central",
  mi: "central",
  mn: "central",
  wi: "central",
  mo: "central",
  ia: "central",
  ks: "central",
  ne: "central",
  nd: "central",
  sd: "central",
  ok: "central",
  ar: "central",
  la: "central",
  ky: "central",
  tn: "central",
  ms: "central",
  al: "central",
  in: "central",
  wv: "east",
};
export function normalizeRegion(value: string): string | null {
  const v = value.trim().toLowerCase();
  return ["east", "central", "west"].includes(v) ? v : (regions[v] ?? null);
}
export function shippingEstimate(
  source: string,
  destination: string,
  service: string,
) {
  const a = normalizeRegion(source),
    b = normalizeRegion(destination);
  const distance =
    a && b
      ? Math.abs(
          ["east", "central", "west"].indexOf(a) -
            ["east", "central", "west"].indexOf(b),
        )
      : null;
  const transit = distance === null ? 5 : 2 + distance;
  return {
    regional_match: distance !== null,
    transit_days: service === "expedited" ? Math.max(1, transit - 1) : transit,
    illustrative_cost_cents:
      (distance === null ? 1500 : 600 + distance * 300) +
      (service === "expedited" ? 600 : 0),
  };
}
export function estimatedArrival(start: Date | string, days: number): string {
  return new Date(new Date(start).getTime() + days * 86_400_000).toISOString();
}
