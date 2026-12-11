import { DEFAULT_RETURN_WINDOW_DAYS } from "../../shared/contracts.js";
// Every number here is a starting assumption for the team to agree on. None is measured.
export const RULES = {
  demandWindowDays: 28,
  /** Fewer delivered-region orders than this means "insufficient history". */
  minOrders: 5,
  leadTimeDays: 5,
  bufferDays: 3,
  /** Cover the destination should have after a transfer. Transit time is added. */
  targetCoverDays: 14,
  transitDays: 2,
  /** A source must hold more than this many days and keep this many after a transfer. */
  sourceProtectionDays: 30,
  /** Units kept at a source that has no recent demand. */
  sourceFloorUnits: 10,
  slowMovingDays: 90,
  quality: {
    /** Deliveries must have had this long to come back, and returns count only inside it. */
    returnWindowDays: DEFAULT_RETURN_WINDOW_DAYS,
    cohortDays: 180,
    minDelivered: 50,
    minDefects: 5,
    minComparatorDelivered: 50,
    rateMultiple: 3,
    rateGap: 0.05,
  },
  /** A dismissed alert stays quiet for this long unless it becomes critical. */
  dismissQuietDays: 7,
  reevaluateHours: 24,
} as const;

/** Warehouse regions and the delivery regions they serve (US state codes, plus the plain names). */
const STATES: Record<string, string[]> = {
  east: "CT DC DE FL GA MA MD ME NC NH NJ NY PA RI SC VA VT WV".split(" "),
  central: "AL AR IA IL IN KS KY LA MI MN MO MS ND NE OH OK SD TN TX WI".split(
    " ",
  ),
  west: "AK AZ CA CO HI ID MT NM NV OR UT WA WY".split(" "),
};
const REGION = new Map<string, string>();
for (const [region, states] of Object.entries(STATES)) {
  REGION.set(region, region);
  for (const state of states) REGION.set(state.toLowerCase(), region);
}
/** Returns null for a region we do not recognize. Those units are reported, never guessed. */
export function serviceRegion(destinationRegion: string): string | null {
  return REGION.get(destinationRegion.trim().toLowerCase()) ?? null;
}
