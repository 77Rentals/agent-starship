import { describe, expect, it } from "vitest";
import { looksFor, propFor } from "@/bridge/world/looks";
import { STATIONS } from "@/bridge/stations";
import { CONSOLES } from "@/bridge/world/layout";

const indexOf = (key: string) => STATIONS.findIndex((s) => s.key === key);

/** Pairs of station indices that stand next to each other: list order, and desks side by side in a room. */
function neighbours(): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < STATIONS.length; i++) out.push([i, i + 1]);
  const byRoom = new Map<string, string[]>();
  Object.entries(CONSOLES).forEach(([key, c]) => byRoom.set(c.room, [...(byRoom.get(c.room) ?? []), key]));
  byRoom.forEach((keys) => {
    const row = [...keys].sort((a, b) => CONSOLES[a].pos[0] - CONSOLES[b].pos[0] || CONSOLES[a].pos[1] - CONSOLES[b].pos[1]);
    for (let i = 0; i + 1 < row.length; i++) out.push([indexOf(row[i]), indexOf(row[i + 1])]);
  });
  return out;
}

describe("looksFor", () => {
  it("returns valid features for every station", () => {
    STATIONS.forEach((_, i) => {
      const l = looksFor(i);
      expect([0, 1, 2, 3]).toContain(l.hair);
      expect(typeof l.glasses).toBe("boolean");
      expect(typeof l.cap).toBe("boolean");
      expect(Number.isInteger(l.skin)).toBe(true);
      expect(l.skin).toBeGreaterThanOrEqual(0);
      expect(l.skin).toBeLessThan(4);
    });
  });

  it("keeps the looks the first crew already had", () => {
    const was: Record<string, [number, number, boolean, boolean, number]> = {
      captain: [0, 1, false, false, 4],
      "away-team": [0, 0, false, true, 0],
      "chat-bot": [3, 1, true, false, 2],
      lookout: [1, 3, false, false, 3],
    };
    for (const [key, [hair, skin, glasses, cap, hairColor]] of Object.entries(was)) {
      expect(looksFor(indexOf(key)), key).toEqual({ hair, skin, glasses, cap, hairColor });
    }
  });

  it("gives no two stations the same look", () => {
    const keys = STATIONS.map((_, i) => JSON.stringify(looksFor(i)));
    expect(new Set(keys).size).toBe(STATIONS.length);
  });

  it("never gives neighbours the same hair style or skin tone", () => {
    for (const [a, b] of neighbours()) {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(looksFor(a).hair, `hair ${STATIONS[a].key} / ${STATIONS[b].key}`).not.toBe(looksFor(b).hair);
      expect(looksFor(a).skin, `skin ${STATIONS[a].key} / ${STATIONS[b].key}`).not.toBe(looksFor(b).skin);
    }
  });

  it("uses every hair style and skin tone, with a few glasses and caps", () => {
    const all = STATIONS.map((_, i) => looksFor(i));
    expect(new Set(all.map((l) => l.hair)).size).toBe(4);
    expect(new Set(all.map((l) => l.skin)).size).toBe(4);
    // A few: glasses on about a quarter to a half of the crew, caps on about a sixth to a third.
    const glasses = all.filter((l) => l.glasses).length / all.length;
    const caps = all.filter((l) => l.cap).length / all.length;
    expect(glasses).toBeGreaterThanOrEqual(0.2);
    expect(glasses).toBeLessThanOrEqual(0.46);
    expect(caps).toBeGreaterThanOrEqual(0.15);
    expect(caps).toBeLessThanOrEqual(0.31);
  });

  it("is stable, and away team extras past the list still get valid, varied looks", () => {
    expect(looksFor(4)).toEqual(looksFor(4));
    for (let i = STATIONS.length; i < STATIONS.length + 8; i++) {
      const l = looksFor(i);
      expect([0, 1, 2, 3]).toContain(l.hair);
      expect(l.hair).not.toBe(looksFor(i + 1).hair);
      expect(l.skin).not.toBe(looksFor(i + 1).skin);
    }
  });
});

describe("propFor", () => {
  it("hands each role its prop", () => {
    expect(propFor("blog")).toBe("tablet");
    expect(propFor("newsletter")).toBe("tablet");
    expect(propFor("pricing-north")).toBe("calculator");
    expect(propFor("pricing-south")).toBe("calculator");
    expect(propFor("social")).toBe("phone");
    expect(propFor("daily-social")).toBe("phone");
    expect(propFor("listings")).toBe("clipboard");
    expect(propFor("seo-audit")).toBe("magnifier");
  });

  it("gives the others nothing", () => {
    for (const key of ["captain", "outreach", "away-team", "chat-bot", "lookout", "unknown"]) {
      expect(propFor(key)).toBeNull();
    }
  });
});
