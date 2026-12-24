import { describe, it, expect } from "vitest";
import stationsJson from "@/bridge/stations.json";
import type { BridgeState, StationMeta } from "@/bridge/types";
import { shipTime, crewGroups, isOffline, labelText, logText, pcSeen, piChip, piOnline, stationViews, bubbleWord, LABEL_TEXT } from "@/bridge/view";
import { SHIP_TIME_ZONE } from "@/bridge/timeZone";

const stations = stationsJson as StationMeta[];

function blankState(over: Partial<BridgeState> = {}): BridgeState {
  const s: BridgeState["stations"] = {};
  for (const st of stations) {
    s[st.key] = {
      status: "idle",
      label: null,
      target: null,
      count: 0,
      lastActivity: null,
      lastStart: null,
      lastEnd: null,
    };
  }
  return { now: 1793455320, pcLastSeen: 1793455300, stations: s, log: [], ...over };
}

describe("stationViews", () => {
  it("shows the label text and the session count for a working station", () => {
    const state = blankState();
    state.stations.captain = {
      ...state.stations.captain,
      status: "working",
      label: "reading",
      count: 2,
    };
    const captain = stationViews(state, stations).find((v) => v.key === "captain")!;
    expect(captain.status).toBe("working");
    expect(captain.text).toBe("Reading files");
    expect(captain.count).toBe(2);
    expect(captain.name).toBe("Captain's chair");
  });

  it("names the briefed station when the label is briefing", () => {
    expect(labelText("briefing", "listings", stations)).toBe("Briefing Listings");
  });

  it("falls back to Working for a missing or unknown label", () => {
    expect(labelText(null, null, stations)).toBe("Working");
    expect(labelText("briefing", null, stations)).toBe("Briefing");
  });

  it("maps every fixed label word", () => {
    expect(labelText("thinking", null, stations)).toBe("Thinking");
    expect(labelText("editing", null, stations)).toBe("Editing files");
    expect(labelText("command", null, stations)).toBe("Running a command");
    expect(labelText("web", null, stations)).toBe("Researching the web");
    expect(labelText("browser", null, stations)).toBe("Using the browser");
    expect(labelText("working", null, stations)).toBe("Working");
  });

  it("marks coming-soon stations as soon whatever the server says", () => {
    const views = stationViews(blankState(), stations);
    const bot = views.find((v) => v.key === "chat-bot")!;
    expect(bot.status).toBe("soon");
    expect(bot.comingSoon).toBe(true);
    expect(bot.text).toBe("Coming soon");
  });

  it("says Needs you when waiting and At rest when idle", () => {
    const state = blankState();
    state.stations.listings = { ...state.stations.listings, status: "waiting", count: 1 };
    const views = stationViews(state, stations);
    expect(views.find((v) => v.key === "listings")!.text).toBe("Needs you");
    expect(views.find((v) => v.key === "social")!.text).toBe("At rest");
  });

  it("keeps routine start and end times when present", () => {
    const state = blankState();
    state.stations["pricing-south"] = {
      ...state.stations["pricing-south"],
      lastStart: 100,
      lastEnd: 200,
    };
    const v = stationViews(state, stations).find((x) => x.key === "pricing-south")!;
    expect(v.lastStart).toBe(100);
    expect(v.lastEnd).toBe(200);
  });

  it("returns one view per station, in the order of the station list", () => {
    expect(stationViews(blankState(), stations).map((v) => v.key)).toEqual(
      stations.map((s) => s.key),
    );
  });
});

describe("isOffline", () => {
  it("is true when the PC was last seen more than 600 s ago", () => {
    expect(isOffline(blankState({ now: 10000, pcLastSeen: 10000 - 601 }))).toBe(true);
  });
  it("is false at 599 s", () => {
    expect(isOffline(blankState({ now: 10000, pcLastSeen: 10000 - 599 }))).toBe(false);
  });
  it("is true when the PC was never seen", () => {
    expect(isOffline(blankState({ pcLastSeen: null }))).toBe(true);
  });
});

describe("lastSeen", () => {
  it("isOffline reads lastSeen.pc over pcLastSeen", () => {
    expect(isOffline(blankState({ now: 10000, pcLastSeen: 1, lastSeen: { pc: 10000 - 5, pi: null } }))).toBe(false);
  });
  it("falls back to pcLastSeen, then null, when lastSeen has no pc", () => {
    const noPc = { pi: 10000 - 1 } as unknown as BridgeState["lastSeen"];
    expect(pcSeen(blankState({ now: 10000, pcLastSeen: 10000 - 5, lastSeen: noPc }))).toBe(10000 - 5);
    expect(isOffline(blankState({ now: 10000, pcLastSeen: 10000 - 5, lastSeen: noPc }))).toBe(false);
    const neither = { ...blankState({ now: 10000, lastSeen: noPc }), pcLastSeen: undefined } as unknown as BridgeState;
    expect(pcSeen(neither)).toBeNull();
    expect(isOffline(neither)).toBe(true);
  });
  it("Pi traffic does not keep the PC online", () => {
    expect(isOffline(blankState({ now: 10000, lastSeen: { pc: 10000 - 700, pi: 10000 - 1 } }))).toBe(true);
  });
  it("piOnline is true within 10 minutes", () => {
    expect(piOnline(blankState({ now: 10000, lastSeen: { pc: null, pi: 10000 - 599 } }))).toBe(true);
  });
  it("piOnline is false after 10 minutes, when never seen, or without lastSeen", () => {
    expect(piOnline(blankState({ now: 10000, lastSeen: { pc: null, pi: 10000 - 601 } }))).toBe(false);
    expect(piOnline(blankState({ lastSeen: { pc: 1, pi: null } }))).toBe(false);
    expect(piOnline(blankState())).toBe(false);
  });
});

describe("piChip", () => {
  it("says the Pi is online when it was heard from in the last 10 minutes", () => {
    expect(piChip(blankState({ now: 10000, lastSeen: { pc: null, pi: 10000 - 30 } }))).toEqual({ state: "online", text: "Server online" });
  });
  it("gives the last contact on the ship clock once the Pi has been quiet", () => {
    const seen = 1793455320 - 3600;
    expect(piChip(blankState({ now: 1793455320, lastSeen: { pc: 1793455320, pi: seen } }))).toEqual({
      state: "seen",
      text: `Server last contact ${shipTime(seen)}`,
    });
  });
  it("says not connected yet when the Pi was never heard from, or the server predates sources", () => {
    const never = { state: "never", text: "Server not connected yet" };
    expect(piChip(blankState({ lastSeen: { pc: 1, pi: null } }))).toEqual(never);
    expect(piChip(blankState())).toEqual(never);
  });
  it("is not moved by PC traffic", () => {
    expect(piChip(blankState({ now: 10000, pcLastSeen: 10000, lastSeen: { pc: 10000, pi: 10000 - 700 } })).state).toBe("seen");
  });
});

describe("crewGroups", () => {
  const views = () => stationViews(blankState(), stations);

  it("groups every station under its room, in a fixed room order", () => {
    const groups = crewGroups(views());
    expect(groups.map((g) => g.title)).toEqual([
      "Bridge",
      "Ops center",
      "Operations",
      "Science lab",
      "Shuttle bay",
      "Server deck",
      "Comms",
    ]);
    expect(groups.flatMap((g) => g.stations)).toHaveLength(stations.length);
    const keysOf = (title: string) => groups.find((g) => g.title === title)?.stations.map((v) => v.key);
    expect(keysOf("Bridge")).toEqual(["captain"]);
    expect(keysOf("Server deck")).toEqual(["home-server", "ai-scout", "clips", "portrait"]);
    expect(keysOf("Comms")).toEqual(["chat-bot", "lookout"]);
    expect(keysOf("Shuttle bay")).toEqual(["away-team"]);
    expect(keysOf("Ops center")).toHaveLength(8);
    expect(keysOf("Ops center")?.[0]).toBe("ops-lead");
  });

  it("keeps the station order within a room and hands each group its room accent", () => {
    const groups = crewGroups(views());
    const ops = groups.find((g) => g.room === "ops");
    expect(ops?.stations.map((v) => v.key)).toEqual(["listings", "social", "pricing-north", "pricing-south", "daily-social"]);
    for (const g of groups) expect(g.accent).toMatch(/^#[0-9A-F]{6}$/i);
  });

  it("puts a station with no console in a last Crew group instead of dropping it", () => {
    const extra = [...views(), { key: "new-one", name: "New one", division: "science", comingSoon: false, status: "idle" as const, text: "At rest", count: 0 }];
    const groups = crewGroups(extra);
    expect(groups[groups.length - 1].title).toBe("Crew");
    expect(groups[groups.length - 1].stations.map((v) => v.key)).toEqual(["new-one"]);
  });

  it("leaves out empty rooms", () => {
    const groups = crewGroups(views().filter((v) => v.key !== "captain"));
    expect(groups.map((g) => g.title)).not.toContain("Bridge");
  });
});

describe("shipTime", () => {
  it("formats HH:MM in ship time (UTC-5)", () => {
    const unix = 1793455320;
    const expected = new Intl.DateTimeFormat("en-GB", {
      timeZone: SHIP_TIME_ZONE,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(unix * 1000));
    const got = shipTime(unix);
    expect(got).toBe(expected);
    expect(got).toMatch(/^\d{2}:\d{2}$/);
    const utc = new Date(unix * 1000);
    const utcMinutes = utc.getUTCHours() * 60 + utc.getUTCMinutes();
    const [h, m] = got.split(":").map(Number);
    expect((utcMinutes - (h * 60 + m) + 1440) % 1440).toBe(5 * 60);
  });
});

describe("logText", () => {
  it("writes a started line with the time and station name", () => {
    expect(
      logText({ at: 1793455320, station: "pricing-north", kind: "start" }, stations),
    ).toBe(`${shipTime(1793455320)} Pricing, north started`);
  });
  it("writes a finished line", () => {
    expect(logText({ at: 1793455320, station: "captain", kind: "finished" }, stations)).toBe(
      `${shipTime(1793455320)} Captain's chair finished`,
    );
  });
  it("writes a waiting line as needs you", () => {
    expect(logText({ at: 1793455320, station: "listings", kind: "waiting" }, stations)).toBe(
      `${shipTime(1793455320)} Listings needs you`,
    );
  });
});

describe("bubbleWord", () => {
  it("has one single word for every label, taken from the full line", () => {
    for (const label of [...Object.keys(LABEL_TEXT), "briefing"]) {
      const full = labelText(label, "captain", stations);
      const word = bubbleWord(full);
      expect(word, label).toMatch(/^[A-Z][a-z]+$/);
    }
    expect(bubbleWord("Running a command")).toBe("Running");
    expect(bubbleWord("Briefing Revenue")).toBe("Briefing");
    expect(bubbleWord("Briefing")).toBe("Briefing");
  });
});
