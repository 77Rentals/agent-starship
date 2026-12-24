/** Hair style: 0 short crop, 1 top bun, 2 bob, 3 ponytail. */
export type HairStyle = 0 | 1 | 2 | 3;

export type Look = {
  hair: HairStyle;
  glasses: boolean;
  cap: boolean;
  /** Index into the skin palette (four tones). */
  skin: number;
  /** Index into the hair colour palette (five colours). */
  hairColor: number;
};

/**
 * One look per station, in STATIONS order: captain, blog, newsletter, listings, social,
 * pricing-north, pricing-south, daily-social, seo-audit, outreach, away-team, the Ops center
 * (ops-lead, marketplace, orders, partners, data-sync, revenue, customers, channels), the Pi crew
 * (home-server, ai-scout, clips, portrait), chat-bot, lookout. Neighbours in the list and desks
 * side by side never share hair style or skin.
 */
const TABLE: [HairStyle, number, boolean, boolean, number][] = [
  [0, 1, false, false, 4],
  [2, 0, true, false, 3],
  [3, 3, false, true, 1],
  [1, 2, true, false, 0],
  [2, 1, false, true, 2],
  [0, 3, true, false, 1],
  [3, 0, false, false, 2],
  [1, 2, false, false, 3],
  [0, 1, true, false, 0],
  [2, 2, false, false, 1],
  [0, 0, false, true, 0],
  [3, 1, false, false, 0],
  [1, 0, true, false, 0],
  [0, 2, false, false, 1],
  [2, 3, false, true, 4],
  [0, 2, false, false, 3],
  [2, 3, true, false, 3],
  [3, 0, false, false, 3],
  [2, 2, false, false, 3],
  [0, 1, false, false, 0],
  [3, 2, true, false, 3],
  [1, 1, false, true, 4],
  [0, 0, false, false, 1],
  [3, 1, true, false, 2],
  [1, 3, false, false, 3],
];

/** Away team extras past the list wrap round the table, so they differ from their neighbours too. */
export function looksFor(stationIndex: number): Look {
  const n = TABLE.length;
  const i = ((Math.floor(stationIndex) % n) + n) % n;
  const [hair, skin, glasses, cap, hairColor] = TABLE[i];
  return { hair, glasses, cap, skin, hairColor };
}

export type RoleProp = "tablet" | "calculator" | "phone" | "clipboard" | "magnifier";

const PROPS: Record<string, RoleProp> = {
  "blog": "tablet",
  "newsletter": "tablet",
  "pricing-north": "calculator",
  "pricing-south": "calculator",
  social: "phone",
  "daily-social": "phone",
  listings: "clipboard",
  "seo-audit": "magnifier",
};

/** What a crew member holds while working at their console. */
export function propFor(station: string): RoleProp | null {
  return PROPS[station] ?? null;
}
