import { StrictMode } from "react";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import App from "@/bridge/App";
import { fetchBridge, type BridgeResult } from "@/bridge/api";
import { demoState } from "@/bridge/demo";
import { STATIONS } from "@/bridge/stations";
import type { BridgeState } from "@/bridge/types";
import { stationViews } from "@/bridge/view";
import { crewGoals } from "@/bridge/world/crew";
import type { WorldProps } from "@/bridge/world/World";
import { canUseWebGL } from "@/bridge/world/webgl";
import { MockAudioContext, lastContext, stubAudio } from "./audioMock";
import stations from "@/bridge/stations.json";

const NOW = 1793455320;

// The real World needs WebGL; the stub draws each figure as a button.
const world = vi.hoisted(() => ({
  fail: false,
  pending: null as Promise<void> | null,
  goals: [] as unknown[],
}));

vi.mock("@/bridge/world/webgl", () => ({ canUseWebGL: vi.fn(() => false) }));

vi.mock("@/bridge/world/World", () => ({
  default: function StubWorld({
    goals,
    focusId,
    onSelect,
    filmMode,
    onContextLost,
    night,
    shuttle,
    viewscreenText,
    cheers,
    followId,
    onFollowEnd,
    jumpTo,
    resetNonce,
  }: WorldProps) {
    if (world.fail) throw new Error("No WebGL");
    if (world.pending) throw world.pending;
    world.goals.push(goals);
    return (
      <div
        data-testid="world"
        data-focus={focusId ?? ""}
        data-film={String(filmMode)}
        data-night={String(night)}
        data-shuttle={shuttle ?? ""}
        data-viewscreen={viewscreenText ?? ""}
        data-cheers={JSON.stringify(cheers ?? {})}
        data-follow={followId ?? ""}
        data-jump={jumpTo ? `${jumpTo.room}:${jumpTo.nonce}` : ""}
        data-reset={String(resetNonce ?? 0)}
      >
        {goals.map((g) => (
          <button key={g.id} type="button" onClick={() => onSelect(g.station)}>
            {`Figure ${g.id}`}
          </button>
        ))}
        <button type="button" onClick={() => onContextLost?.()}>
          Lose context
        </button>
        <button type="button" onClick={() => onFollowEnd?.()}>
          Drag the camera
        </button>
      </div>
    );
  },
}));

function okBody(over: Record<string, unknown> = {}) {
  return {
    now: NOW,
    pcLastSeen: NOW - 5,
    stations: {
      captain: {
        status: "working",
        label: "reading",
        target: null,
        count: 1,
        lastActivity: NOW - 2,
        lastStart: null,
        lastEnd: null,
      },
    },
    log: [],
    ...over,
  };
}

function idle(over: Record<string, unknown> = {}) {
  return {
    status: "idle",
    label: null,
    target: null,
    count: 0,
    lastActivity: null,
    lastStart: null,
    lastEnd: null,
    ...over,
  };
}

function deckBody() {
  return okBody({
    stations: {
      captain: idle({ status: "working", label: "reading", count: 2, lastActivity: NOW - 2 }),
      social: idle({ status: "waiting", count: 1, lastActivity: NOW - 30 }),
      "pricing-south": idle({ lastStart: NOW - 3600, lastEnd: NOW - 1800 }),
    },
    log: [
      { at: NOW - 3600, station: "pricing-south", kind: "start" },
      { at: NOW - 1800, station: "pricing-south", kind: "finished" },
      { at: NOW - 600, station: "captain", kind: "start" },
      { at: NOW - 30, station: "social", kind: "waiting" },
    ],
  });
}

/** The deck body with one finish in the current ship hour (its own is from the hour before). */
function deckBodyWithFinish() {
  const body = deckBody();
  return { ...body, log: [...body.log, { at: NOW - 60, station: "pricing-south", kind: "finished" }] };
}

/** "finished" log lines for these stations, logged in the second of the first poll. */
function finishedBy(...keys: string[]) {
  return keys.map((station) => ({ at: NOW, station, kind: "finished" }));
}

// The page's feed is stubbed: these tests choose what each poll answers.
vi.mock("@/bridge/api", () => ({ fetchBridge: vi.fn() }));

function ok(state: unknown): Promise<BridgeResult> {
  return Promise.resolve({ kind: "ok", state: state as BridgeState });
}

function failed(): Promise<BridgeResult> {
  return Promise.resolve({ kind: "error" });
}

function setHidden(value: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
}

describe("Bridge App", () => {
  const fetchMock = vi.mocked(fetchBridge);

  beforeEach(() => {
    vi.useFakeTimers();
    setHidden(false);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    setHidden(false);
  });

  async function mount() {
    render(<App />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }

  it("renders the stations from a good poll", async () => {
    fetchMock.mockImplementation(() => ok(okBody()));
    await mount();
    expect(screen.getByText("Captain's chair")).toBeInTheDocument();
    expect(screen.getByText("Pricing, south")).toBeInTheDocument();
    expect(screen.getByText("Reading files")).toBeInTheDocument();
    expect(screen.queryByText(/Ship at rest/)).not.toBeInTheDocument();
  });

  it("shows the flat deck with all 25 station names when there is no WebGL", async () => {
    vi.mocked(canUseWebGL).mockReturnValueOnce(false);
    fetchMock.mockImplementation(() => ok(okBody()));
    await mount();
    const deck = screen.getByRole("region", { name: "Stations" });
    expect(screen.queryByTestId("world")).not.toBeInTheDocument();
    expect(stations).toHaveLength(25);
    for (const s of stations) expect(within(deck).getByText(s.name)).toBeInTheDocument();
  });

  it("shows the real demo's log in a station's sheet and counts this hour's finishes", async () => {
    const { fetchBridge: realFetch } = await vi.importActual<typeof import("@/bridge/api")>("@/bridge/api");
    fetchMock.mockImplementation(realFetch);
    // Half past a ship hour.
    const hourStart = NOW - (NOW % 3600);
    vi.setSystemTime((hourStart + 1800) * 1000);
    await mount();
    // Counted apart from the log: every time some station's lastEnd moved since the hour began.
    let finished = 0;
    for (let now = hourStart; now <= hourStart + 1800; now++) {
      finished += Object.values(demoState(now).stations).filter((x) => x.lastEnd === now).length;
    }
    expect(finished).toBeGreaterThan(80);
    expect(screen.getByText(`${finished} finished this hour`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Listings: / }));
    const dialog = screen.getByRole("dialog", { name: "Listings" });
    expect(within(dialog).queryByText(/Nothing logged/)).not.toBeInTheDocument();
    expect(within(dialog).getAllByText(/Listings finished$/).length).toBeGreaterThan(0);
  });

  it("says on the page that the demo is simulated", async () => {
    fetchMock.mockImplementation(() => ok(okBody()));
    await mount();
    expect(screen.getByText("Simulated demo")).toBeVisible();
  });

  it("says what it is and links to the source", async () => {
    fetchMock.mockImplementation(() => ok(okBody()));
    await mount();
    expect(screen.getByRole("heading", { level: 1, name: "Agent Starship" })).toBeVisible();
    expect(screen.getByText("AI agents at work, shown as a toy crew")).toBeVisible();
    expect(screen.getByRole("link", { name: "Source on GitHub" })).toHaveAttribute(
      "href",
      "https://github.com/77Rentals/agent-starship",
    );
  });

  it("shows the offline banner with the last contact time", async () => {
    fetchMock.mockImplementation(() => ok(okBody({ pcLastSeen: NOW - 700 })));
    await mount();
    expect(screen.getByText(/^Ship at rest, last contact \d{2}:\d{2}$/)).toBeInTheDocument();
  });

  it("says No contact yet when the PC was never seen", async () => {
    fetchMock.mockImplementation(() => ok(okBody({ pcLastSeen: null })));
    await mount();
    expect(screen.getByText("Ship at rest, no contact yet")).toBeInTheDocument();
  });

  it("keeps the offline banner up while only the Pi is talking", async () => {
    fetchMock.mockImplementation(() =>
      ok(okBody({ pcLastSeen: NOW - 700, lastSeen: { pc: NOW - 700, pi: NOW - 5 } })),
    );
    await mount();
    expect(screen.getByText(/^Ship at rest, last contact \d{2}:\d{2}$/)).toBeInTheDocument();
    expect(screen.getByText("Server online")).toBeInTheDocument();
  });

  it("takes the PC contact time from lastSeen.pc", async () => {
    fetchMock.mockImplementation(() => ok(okBody({ pcLastSeen: null, lastSeen: { pc: NOW - 5, pi: null } })));
    await mount();
    expect(screen.queryByText(/Ship at rest/)).not.toBeInTheDocument();
  });

  it("names the PC's last contact from lastSeen.pc, never the Pi's", async () => {
    fetchMock.mockImplementation(() => ok(okBody({ pcLastSeen: null, lastSeen: { pc: NOW - 3600, pi: NOW - 5 } })));
    await mount();
    expect(screen.getByText(/^Ship at rest, last contact \d{2}:\d{2}$/)).toBeInTheDocument();
  });

  describe("Pi chip", () => {
    it("says the Pi is online", async () => {
      fetchMock.mockImplementation(() => ok(okBody({ lastSeen: { pc: NOW - 5, pi: NOW - 40 } })));
      await mount();
      expect(screen.getByText("Server online")).toHaveAttribute("data-state", "online");
    });

    it("gives the last contact when the Pi has gone quiet, even with the PC online", async () => {
      fetchMock.mockImplementation(() => ok(okBody({ lastSeen: { pc: NOW - 5, pi: NOW - 3600 } })));
      await mount();
      expect(screen.getByText(/^Server last contact \d{2}:\d{2}$/)).toHaveAttribute("data-state", "seen");
      expect(screen.queryByText(/Ship at rest/)).not.toBeInTheDocument();
    });

    it("says not connected yet when the Pi was never heard from", async () => {
      fetchMock.mockImplementation(() => ok(okBody()));
      await mount();
      expect(screen.getByText("Server not connected yet")).toHaveAttribute("data-state", "never");
    });
  });

  it("shows a connection message when the request fails", async () => {
    fetchMock.mockImplementation(() => failed());
    await mount();
    expect(screen.getByText(/Cannot reach the bridge/)).toBeInTheDocument();
  });

  it("polls again after 3000 ms", async () => {
    fetchMock.mockImplementation(() => ok(okBody()));
    await mount();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the last good view and shows Reconnecting when a later poll fails", async () => {
    fetchMock.mockImplementationOnce(() => ok(okBody()));
    fetchMock.mockImplementation(() => failed());
    await mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByText("Captain's chair")).toBeInTheDocument();
    expect(screen.getByText("Reconnecting")).toBeInTheDocument();
    expect(screen.queryByText(/Cannot reach the bridge/)).not.toBeInTheDocument();
  });

  it("clears Reconnecting when a poll succeeds again", async () => {
    fetchMock.mockImplementationOnce(() => ok(okBody()));
    fetchMock.mockImplementationOnce(() => failed());
    fetchMock.mockImplementation(() => ok(okBody()));
    await mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByText("Reconnecting")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.queryByText("Reconnecting")).not.toBeInTheDocument();
    expect(screen.getByText("Captain's chair")).toBeInTheDocument();
  });

  it("dims the deck and shows the last update time after a minute of failed polls", async () => {
    // 09:02 ship time; Date is faked along with the timers
    vi.setSystemTime(NOW * 1000);
    fetchMock.mockImplementationOnce(() => ok(okBody()));
    fetchMock.mockImplementation(() => failed());
    await mount();
    const main = screen.getByRole("main");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(57_000);
    });
    expect(screen.getByText("Reconnecting")).toBeInTheDocument();
    expect(screen.queryByText(/^Last update/)).not.toBeInTheDocument();
    expect(main).not.toHaveClass("bridge-stale");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByText("Last update 09:02")).toBeInTheDocument();
    expect(main).toHaveClass("bridge-stale");
    expect(screen.getByText("Captain's chair")).toBeInTheDocument();
  });

  it("lights the deck again when a poll succeeds after a long outage", async () => {
    vi.setSystemTime(NOW * 1000);
    fetchMock.mockImplementationOnce(() => ok(okBody()));
    fetchMock.mockImplementation(() => failed());
    await mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(63_000);
    });
    expect(screen.getByRole("main")).toHaveClass("bridge-stale");
    fetchMock.mockImplementation(() => ok(okBody()));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByRole("main")).not.toHaveClass("bridge-stale");
    expect(screen.queryByText(/^Last update/)).not.toBeInTheDocument();
    expect(screen.queryByText("Reconnecting")).not.toBeInTheDocument();
  });

  it("skips a tick while the previous request is still pending", async () => {
    let release: (r: BridgeResult) => void = () => {};
    fetchMock.mockImplementationOnce(
      () => new Promise<BridgeResult>((resolve) => (release = resolve)),
    );
    fetchMock.mockImplementation(() => ok(okBody()));
    await mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      release(await ok(okBody()));
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("pauses while hidden and resumes with one timer when visible again", async () => {
    fetchMock.mockImplementation(() => ok(okBody()));
    await mount();
    setHidden(true);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    setHidden(false);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not fetch while the tab is hidden, and resumes when visible", async () => {
    fetchMock.mockImplementation(() => ok(okBody()));
    await mount();
    setHidden(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    setHidden(false);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  describe("deck", () => {
    it("gives every station its own seat on the desktop deck, the newer crew in two rows below the arc", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      const seats = [...document.querySelectorAll<HTMLLIElement>(".deck-seats > li")];
      expect(seats).toHaveLength(stations.length);
      const spots = seats.map((li) => {
        expect(li).toHaveClass("seat-placed");
        return `${li.style.getPropertyValue("--row")}:${li.style.getPropertyValue("--col")}`;
      });
      expect(new Set(spots).size).toBe(stations.length);
      const rowOf = (key: string) =>
        document.getElementById(`station-${key}`)?.closest("li")?.style.getPropertyValue("--row");
      expect(rowOf("ops-lead")).toBe("3");
      expect(rowOf("portrait")).toBe("4");
      // The first row under the arc keeps clear of the front row's lift.
      expect(document.getElementById("station-ops-lead")?.closest("li")).toHaveClass("seat-gap");
      expect(document.getElementById("station-home-server")?.closest("li")).not.toHaveClass("seat-gap");
    });

    it("draws every station as a button labelled with its name and status", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      const expected: Record<string, [string, string]> = {
        captain: ["working", "Reading files"],
        social: ["waiting", "Needs you"],
        "chat-bot": ["soon", "Coming soon"],
        lookout: ["soon", "Coming soon"],
      };
      for (const s of stations) {
        const [status, text] = expected[s.key] ?? ["idle", "At rest"];
        const button = screen.getByRole("button", { name: `${s.name}: ${text}` });
        expect(button).toHaveAttribute("data-status", status);
      }
    });

    it("shows a badge when more than one session works a station", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      const captain = screen.getByRole("button", { name: "Captain's chair: Reading files" });
      expect(within(captain).getByText("×2")).toBeInTheDocument();
    });

    it("opens a station sheet with its last start in ship time", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      fireEvent.click(screen.getByRole("button", { name: "Pricing, south: At rest" }));
      const dialog = screen.getByRole("dialog", { name: "Pricing, south" });
      expect(dialog).toHaveAttribute("aria-modal", "true");
      expect(within(dialog).getByText("08:02")).toBeInTheDocument();
      expect(within(dialog).getByText("08:32")).toBeInTheDocument();
      expect(within(dialog).getByText("08:32 Pricing, south finished")).toBeInTheDocument();
      expect(within(dialog).queryByText(/Captain's chair started/)).not.toBeInTheDocument();
      expect(dialog.contains(document.activeElement)).toBe(true);
    });

    it("closes the sheet on Escape and puts focus back on the station", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      const button = screen.getByRole("button", { name: "Pricing, south: At rest" });
      fireEvent.click(button);
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(document.activeElement).toBe(button);
    });

    it("closes the sheet with its close button", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      fireEvent.click(screen.getByRole("button", { name: "Pricing, south: At rest" }));
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("shows the newest log line first on the viewscreen", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      const screenRegion = screen.getByRole("region", { name: "Viewscreen" });
      const lines = within(screenRegion).getAllByRole("listitem");
      expect(lines[0]).toHaveTextContent("Social media needs you");
      expect(lines[lines.length - 1]).toHaveTextContent("Pricing, south started");
    });

    it("keeps at most six lines on the viewscreen", async () => {
      const log = Array.from({ length: 9 }, (_, i) => ({
        at: NOW - 900 + i * 60,
        station: "captain",
        kind: "start",
      }));
      fetchMock.mockImplementation(() => ok(okBody({ log })));
      await mount();
      const screenRegion = screen.getByRole("region", { name: "Viewscreen" });
      expect(within(screenRegion).getAllByRole("listitem")).toHaveLength(6);
    });

    it("puts the offline note on the viewscreen", async () => {
      fetchMock.mockImplementation(() => ok(okBody({ pcLastSeen: null })));
      await mount();
      const screenRegion = screen.getByRole("region", { name: "Viewscreen" });
      expect(within(screenRegion).getByText("Ship at rest, no contact yet")).toBeInTheDocument();
    });
  });

  describe("mission toasts", () => {
    const region = () => screen.getByRole("status", { name: "Mission updates" });
    const toasts = () => within(region()).queryAllByRole("button", { name: /^Mission complete: / });
    const working = (key: string) => ({ [key]: idle({ status: "working", label: "reading", count: 1 }) });

    async function poll() {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
    }

    it("shows nothing on first load, even with finished work in the log", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      expect(toasts()).toHaveLength(0);
    });

    it("keeps an empty polite live region mounted before any toast", async () => {
      fetchMock.mockImplementation(() => ok(okBody()));
      await mount();
      const live = region();
      expect(live).toBeEmptyDOMElement();
      expect(live).toHaveAttribute("aria-live", "polite");
      expect(live).toHaveAttribute("aria-atomic", "false");
    });

    it("moves focus to the next toast when the focused one times out, then back where it was", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody({ stations: { ...working("captain"), ...working("social") } })));
      fetchMock.mockImplementationOnce(() =>
        ok(okBody({ stations: { ...working("social") }, log: finishedBy("captain") })),
      );
      fetchMock.mockImplementation(() => ok(okBody({ stations: {}, log: finishedBy("captain", "social") })));
      await mount();
      const start = screen.getByRole("button", { name: /^Listings: / });
      start.focus();
      await poll();
      const first = within(region()).getByRole("button", { name: "Mission complete: Captain's chair" });
      first.focus();
      await poll();
      expect(toasts().map((t) => t.textContent)).toEqual(["Mission complete: Social media", "Mission complete: Captain's chair"]);
      expect(document.activeElement).toBe(first);
      // The captain's toast is 3 s older, so it times out first and focus moves to the next.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1100);
      });
      expect(toasts()).toHaveLength(1);
      expect(document.activeElement).toHaveTextContent("Mission complete: Social media");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(toasts()).toHaveLength(0);
      expect(document.activeElement).toBe(start);
    });

    it("shows a toast when a station finishes and hides it after 4 seconds", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody()));
      fetchMock.mockImplementation(() => ok(okBody({ stations: { captain: idle() }, log: finishedBy("captain") })));
      await mount();
      await poll();
      const toast = within(region()).getByRole("button", { name: "Mission complete: Captain's chair" });
      expect(toast.closest("[role=status]")).toBe(region());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3900);
      });
      expect(toasts()).toHaveLength(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(toasts()).toHaveLength(0);
    });

    it("fires once per finish, not on every poll after it", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody()));
      fetchMock.mockImplementation(() => ok(okBody({ stations: { captain: idle() }, log: finishedBy("captain") })));
      await mount();
      await poll();
      expect(toasts()).toHaveLength(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4100);
      });
      expect(toasts()).toHaveLength(0);
      await poll();
      await poll();
      expect(toasts()).toHaveLength(0);
    });

    it("waiting then idle counts as a finish too", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody({ stations: { social: idle({ status: "waiting", count: 1 }) } })));
      fetchMock.mockImplementation(() => ok(okBody({ stations: {}, log: finishedBy("social") })));
      await mount();
      await poll();
      expect(screen.getByRole("button", { name: "Mission complete: Social media" })).toBeInTheDocument();
    });

    it("stacks up to three, newest on top", async () => {
      fetchMock.mockImplementationOnce(() =>
        ok(okBody({ stations: { ...working("captain"), ...working("social"), ...working("newsletter"), ...working("listings") } })),
      );
      fetchMock.mockImplementationOnce(() =>
        ok(okBody({ stations: { ...working("newsletter"), ...working("listings") }, log: finishedBy("captain", "social") })),
      );
      fetchMock.mockImplementation(() =>
        ok(okBody({ stations: {}, log: finishedBy("captain", "social", "newsletter", "listings") })),
      );
      await mount();
      await poll();
      expect(toasts().map((t) => t.textContent)).toEqual(["Mission complete: Social media", "Mission complete: Captain's chair"]);
      await poll();
      expect(toasts().map((t) => t.textContent)).toEqual([
        "Mission complete: Listings",
        "Mission complete: Newsletter",
        "Mission complete: Social media",
      ]);
    });

    it("keeps only three when more finish at once", async () => {
      const keys = ["captain", "social", "listings", "newsletter"];
      fetchMock.mockImplementationOnce(() => ok(okBody({ stations: Object.assign({}, ...keys.map(working)) })));
      fetchMock.mockImplementation(() => ok(okBody({ stations: {}, log: finishedBy(...keys) })));
      await mount();
      await poll();
      expect(toasts()).toHaveLength(3);
    });

    it("keeps the same order under StrictMode", async () => {
      // StrictMode mounts the polling effect twice, so the first state is fetched twice.
      const both = () => ok(okBody({ stations: { ...working("captain"), ...working("social") } }));
      fetchMock.mockImplementationOnce(both);
      fetchMock.mockImplementationOnce(both);
      fetchMock.mockImplementation(() => ok(okBody({ stations: {}, log: finishedBy("captain", "social") })));
      render(
        <StrictMode>
          <App />
        </StrictMode>,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      await poll();
      expect(toasts().map((t) => t.textContent)).toEqual(["Mission complete: Social media", "Mission complete: Captain's chair"]);
    });

    it("closes a toast when it is clicked", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody()));
      fetchMock.mockImplementation(() => ok(okBody({ stations: { captain: idle() }, log: finishedBy("captain") })));
      await mount();
      await poll();
      fireEvent.click(screen.getByRole("button", { name: "Mission complete: Captain's chair" }));
      expect(toasts()).toHaveLength(0);
    });

    it("compares against the last good state across failed polls", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody()));
      fetchMock.mockImplementationOnce(() => failed());
      fetchMock.mockImplementation(() => ok(okBody({ stations: { captain: idle() }, log: finishedBy("captain") })));
      await mount();
      await poll();
      expect(toasts()).toHaveLength(0);
      await poll();
      expect(screen.getByRole("button", { name: "Mission complete: Captain's chair" })).toBeInTheDocument();
    });

    it("ignores coming-soon stations", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody({ stations: working("lookout") })));
      fetchMock.mockImplementation(() => ok(okBody({ stations: {}, log: finishedBy("lookout") })));
      await mount();
      await poll();
      expect(toasts()).toHaveLength(0);
    });

    it("stays quiet when a silent session expires: idle without a finished line", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody()));
      fetchMock.mockImplementation(() => ok(okBody({ stations: { captain: idle() } })));
      await mount();
      await poll();
      await poll();
      expect(toasts()).toHaveLength(0);
    });
  });

  describe("3D world", () => {
    beforeEach(() => {
      vi.mocked(canUseWebGL).mockReturnValue(true);
    });

    afterEach(() => {
      vi.mocked(canUseWebGL).mockReturnValue(false);
      world.fail = false;
      world.pending = null;
      world.goals = [];
    });

    const crewPanel = () => screen.queryByRole("region", { name: "Crew" });
    const ticker = () => screen.queryByRole("region", { name: "Ship's log" });
    const stub = () => screen.getByTestId("world");

    it("shows the world with a crew panel instead of the 2D deck", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      expect(stub()).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Stations" })).not.toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Viewscreen" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Figure captain" })).toBeInTheDocument();
    });

    it("keeps the top bar, crew panel and log steady while the ship is still loading", async () => {
      world.pending = new Promise<void>(() => {});
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      expect(screen.getByText("Opening the ship")).toHaveAttribute("role", "status");
      expect(screen.queryByTestId("world")).not.toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Stations" })).not.toBeInTheDocument();
      expect(within(crewPanel()!).getAllByRole("button")).toHaveLength(stations.length);
      expect(ticker()).toBeInTheDocument();
      expect(screen.getByText("Good morning, Captain")).toBeInTheDocument();
      expect(document.querySelectorAll("#station-captain")).toHaveLength(1);
    });

    it("greets the captain with the ship clock and the crew counters", async () => {
      fetchMock.mockImplementation(() => ok(deckBodyWithFinish()));
      await mount();
      expect(screen.getByText("Good morning, Captain")).toBeInTheDocument();
      expect(screen.getByText("Ship time 09:02")).toBeInTheDocument();
      expect(screen.getByText("1 at work")).toBeInTheDocument();
      expect(screen.getByText("1 waiting")).toBeInTheDocument();
      expect(screen.getByText("1 finished this hour")).toBeInTheDocument();
    });

    it("lists all 25 stations in the crew panel with their status", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      const panel = crewPanel()!;
      expect(stations).toHaveLength(25);
      expect(within(panel).getAllByRole("button")).toHaveLength(stations.length);
      expect(within(panel).getByRole("button", { name: "Social media: Needs you" })).toHaveAttribute(
        "data-status",
        "waiting",
      );
      expect(within(panel).getByRole("button", { name: "Lookout: Coming soon" })).toBeInTheDocument();
      const captain = within(panel).getByRole("button", { name: "Captain's chair: Reading files, 2 sessions" });
      expect(within(captain).getByText("×2")).toBeInTheDocument();
    });

    it("groups the crew panel by room under small headings", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      const panel = crewPanel()!;
      const groups = within(panel).getAllByRole("group");
      expect(groups.map((g) => g.getAttribute("aria-label") ?? within(g).getByRole("heading").textContent)).toEqual([
        "Bridge",
        "Ops center",
        "Operations",
        "Science lab",
        "Shuttle bay",
        "Server deck",
        "Comms",
      ]);
      const pi = within(panel).getByRole("group", { name: "Server deck" });
      expect(within(pi).getAllByRole("button").map((b) => b.getAttribute("id"))).toEqual([
        "station-home-server",
        "station-ai-scout",
        "station-clips",
        "station-portrait",
      ]);
      expect(within(panel).getByRole("group", { name: "Operations" })).toContainElement(
        within(panel).getByRole("button", { name: "Social media: Needs you" }),
      );
    });

    it("names the session count in a crew row only when more than one session works it", async () => {
      fetchMock.mockImplementation(() =>
        ok(
          okBody({
            stations: {
              captain: idle({ status: "working", label: "reading", count: 3, lastActivity: NOW - 2 }),
              social: idle({ status: "waiting", count: 1, lastActivity: NOW - 30 }),
            },
          }),
        ),
      );
      await mount();
      const panel = crewPanel()!;
      expect(within(panel).getByRole("button", { name: "Captain's chair: Reading files, 3 sessions" })).toBeInTheDocument();
      expect(within(panel).getByRole("button", { name: "Social media: Needs you" })).toBeInTheDocument();
    });

    it("hands the ship the same goals when a poll changes nothing it shows", async () => {
      // Idle crew change spots every few seconds, so start where the next 3 s show nobody moving.
      const shown = (now: number) =>
        JSON.stringify(crewGoals(stationViews({ ...deckBody(), now, pcLastSeen: now } as BridgeState, STATIONS), now));
      let start = NOW;
      while (start < NOW + 600 && shown(start + 3) !== shown(start + 6)) start += 1;
      expect(start - NOW).toBeLessThan(600);
      let polls = 0;
      fetchMock.mockImplementation(() => {
        polls += 1;
        // Later polls move the clock on, but no station changes.
        return ok({ ...deckBody(), now: start + polls * 3, pcLastSeen: start + polls * 3 });
      });
      await mount();
      const first = world.goals[world.goals.length - 1];
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(world.goals.length).toBeGreaterThan(1);
      expect(world.goals[world.goals.length - 1]).toBe(first);

      fetchMock.mockImplementation(() =>
        ok(okBody({ stations: { captain: idle({ status: "working", label: "reading", count: 1 }) } })),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(world.goals[world.goals.length - 1]).not.toBe(first);
    });

    it("opens the sheet from a crew row, flies the camera there, and lets go after closing", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      const row = within(crewPanel()!).getByRole("button", { name: "Pricing, south: At rest" });
      fireEvent.click(row);
      expect(screen.getByRole("dialog", { name: "Pricing, south" })).toBeInTheDocument();
      expect(stub()).toHaveAttribute("data-focus", "pricing-south");
      expect(row).toHaveAttribute("aria-current", "true");
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(document.activeElement).toBe(row);
      expect(stub()).toHaveAttribute("data-focus", "pricing-south");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(stub()).toHaveAttribute("data-focus", "");
    });

    it("opens the sheet when a figure is clicked", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      fireEvent.click(screen.getByRole("button", { name: "Figure social" }));
      expect(screen.getByRole("dialog", { name: "Social media" })).toBeInTheDocument();
      expect(stub()).toHaveAttribute("data-focus", "social");
    });

    it("keeps the camera on a station opened soon after another closed", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      fireEvent.click(screen.getByRole("button", { name: "Pricing, south: At rest" }));
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      fireEvent.click(screen.getByRole("button", { name: "Social media: Needs you" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(stub()).toHaveAttribute("data-focus", "social");
    });

    it("runs the newest eight log lines along the ticker, newest first", async () => {
      const log = Array.from({ length: 10 }, (_, i) => ({
        at: NOW - 600 + i * 60,
        station: i === 9 ? "social" : "captain",
        kind: i === 9 ? "waiting" : "start",
      }));
      fetchMock.mockImplementation(() => ok(okBody({ log })));
      await mount();
      const lines = within(ticker()!).getAllByRole("listitem");
      expect(lines).toHaveLength(8);
      expect(lines[0]).toHaveTextContent("Social media needs you");
    });

    it("keeps saying the demo is simulated in film mode", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      fireEvent.click(screen.getByRole("button", { name: "Film mode" }));
      expect(screen.getByText("Simulated demo")).toBeVisible();
    });

    it("film mode hides the panels and Escape brings them back", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      fireEvent.click(screen.getByRole("button", { name: "Film mode" }));
      expect(crewPanel()).not.toBeInTheDocument();
      expect(ticker()).not.toBeInTheDocument();
      expect(screen.queryByText("Good morning, Captain")).not.toBeInTheDocument();
      expect(stub()).toHaveAttribute("data-film", "true");
      expect(screen.getByRole("button", { name: "Exit film mode" })).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(crewPanel()).toBeInTheDocument();
      expect(ticker()).toBeInTheDocument();
      expect(stub()).toHaveAttribute("data-film", "false");
      expect(screen.queryByRole("button", { name: "Exit film mode" })).not.toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Film mode" }));
    });

    it("the exit button leaves film mode and fades while the pointer rests", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      fireEvent.click(screen.getByRole("button", { name: "Film mode" }));
      const exit = screen.getByRole("button", { name: "Exit film mode" });
      expect(exit).not.toHaveAttribute("data-idle");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(exit).toHaveAttribute("data-idle", "true");
      fireEvent.pointerMove(window);
      expect(exit).not.toHaveAttribute("data-idle");
      fireEvent.click(exit);
      expect(crewPanel()).toBeInTheDocument();
    });

    describe("camera controls", () => {
      const jumps = () => screen.getByRole("group", { name: "Camera" });

      it("shows one button per room plus Reset view", async () => {
        fetchMock.mockImplementation(() => ok(deckBody()));
        await mount();
        const names = within(jumps())
          .getAllByRole("button")
          .map((b) => b.textContent);
        expect(names).toEqual([
          "Bridge",
          "Ops center",
          "Operations",
          "Science lab",
          "Shuttle bay",
          "Server deck",
          "Crew lounge",
          "Engineering",
          "Comms",
          "Reset view",
        ]);
      });

      it("flies the camera to a room with a fresh nonce each time", async () => {
        fetchMock.mockImplementation(() => ok(deckBody()));
        await mount();
        expect(stub()).toHaveAttribute("data-jump", "");
        fireEvent.click(within(jumps()).getByRole("button", { name: "Science lab" }));
        expect(stub()).toHaveAttribute("data-jump", "science:1");
        fireEvent.click(within(jumps()).getByRole("button", { name: "Science lab" }));
        expect(stub()).toHaveAttribute("data-jump", "science:2");
        fireEvent.click(within(jumps()).getByRole("button", { name: "Bridge" }));
        expect(stub()).toHaveAttribute("data-jump", "bridge:3");
      });

      it("Reset view hands the ship a new reset nonce", async () => {
        fetchMock.mockImplementation(() => ok(deckBody()));
        await mount();
        expect(stub()).toHaveAttribute("data-reset", "0");
        fireEvent.click(screen.getByRole("button", { name: "Reset view" }));
        expect(stub()).toHaveAttribute("data-reset", "1");
        fireEvent.click(screen.getByRole("button", { name: "Reset view" }));
        expect(stub()).toHaveAttribute("data-reset", "2");
      });

      it("hides the room buttons in film mode", async () => {
        fetchMock.mockImplementation(() => ok(deckBody()));
        await mount();
        fireEvent.click(screen.getByRole("button", { name: "Film mode" }));
        expect(screen.queryByRole("group", { name: "Camera" })).not.toBeInTheDocument();
      });

      async function follow(figure = "Figure social") {
        fireEvent.click(screen.getByRole("button", { name: figure }));
        fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Follow" }));
      }

      it("follows a crew member from their sheet and stops on Stop", async () => {
        fetchMock.mockImplementation(() => ok(deckBody()));
        await mount();
        expect(stub()).toHaveAttribute("data-follow", "");
        await follow();
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(stub()).toHaveAttribute("data-follow", "social");
        expect(screen.getByText("Following Social media").closest('[role="status"]')).not.toBeNull();
        // Only the text is announced, not the Stop button with it.
        expect(screen.getByRole("button", { name: "Stop following" }).closest('[role="status"]')).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Stop following" }));
        expect(stub()).toHaveAttribute("data-follow", "");
        expect(screen.queryByText("Following Social media")).not.toBeInTheDocument();
        expect(document.activeElement).toBe(screen.getByRole("region", { name: "Ship" }));
      });

      it("stops following when the ship says so (manual camera input)", async () => {
        fetchMock.mockImplementation(() => ok(deckBody()));
        await mount();
        await follow();
        fireEvent.click(screen.getByRole("button", { name: "Drag the camera" }));
        expect(stub()).toHaveAttribute("data-follow", "");
        expect(screen.queryByText(/^Following/)).not.toBeInTheDocument();
      });

      it("stops following on a room jump, a reset or film mode", async () => {
        fetchMock.mockImplementation(() => ok(deckBody()));
        await mount();
        await follow();
        fireEvent.click(within(jumps()).getByRole("button", { name: "Comms" }));
        expect(stub()).toHaveAttribute("data-follow", "");
        await follow();
        fireEvent.click(screen.getByRole("button", { name: "Reset view" }));
        expect(stub()).toHaveAttribute("data-follow", "");
        await follow();
        fireEvent.click(screen.getByRole("button", { name: "Film mode" }));
        expect(stub()).toHaveAttribute("data-follow", "");
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByText(/^Following/)).not.toBeInTheDocument();
      });

      it("keeps following when the same figure is opened again, not when another is", async () => {
        fetchMock.mockImplementation(() => ok(deckBody()));
        await mount();
        await follow();
        fireEvent.click(screen.getByRole("button", { name: "Figure social" }));
        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        expect(stub()).toHaveAttribute("data-follow", "social");
        fireEvent.click(screen.getByRole("button", { name: "Figure captain" }));
        expect(stub()).toHaveAttribute("data-follow", "");
      });
    });

    it("in film mode a figure click flies the camera without opening a sheet", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      fireEvent.click(screen.getByRole("button", { name: "Film mode" }));
      fireEvent.click(screen.getByRole("button", { name: "Figure social" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(stub()).toHaveAttribute("data-focus", "social");
      fireEvent.click(screen.getByRole("button", { name: "Figure social" }));
      expect(stub()).toHaveAttribute("data-focus", "");
    });

    it("film mode hides the offline banner and Reconnecting", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody({ pcLastSeen: null })));
      fetchMock.mockImplementation(() => failed());
      await mount();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(screen.getByText("Ship at rest, no contact yet")).toBeInTheDocument();
      expect(screen.getByText("Reconnecting")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Film mode" }));
      expect(screen.queryByText("Ship at rest, no contact yet")).not.toBeInTheDocument();
      expect(screen.queryByText("Reconnecting")).not.toBeInTheDocument();
    });

    it("tells the ship how many finished this hour, or that all is quiet", async () => {
      fetchMock.mockImplementationOnce(() => ok(deckBodyWithFinish()));
      // Nobody aboard at all, so nothing finished, nobody at work and nobody waiting.
      fetchMock.mockImplementation(() => ok(okBody({ stations: {} })));
      await mount();
      expect(stub()).toHaveAttribute("data-viewscreen", "1 finished this hour");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(stub()).toHaveAttribute("data-viewscreen", "All quiet");
    });

    it("does not call a working ship quiet at the top of an hour, when nothing has finished yet", async () => {
      // The real demo, on the first second of a ship hour.
      const hourStart = NOW - (NOW % 3600) + 3600;
      fetchMock.mockImplementation(() => ok(demoState(hourStart)));
      await mount();
      expect(stub()).toHaveAttribute("data-viewscreen", "0 finished this hour");
    });

    it("turns on night mode from the ship clock", async () => {
      // NOW is 09:02 ship time; 20:30 the same day is night.
      fetchMock.mockImplementationOnce(() => ok(okBody()));
      fetchMock.mockImplementation(() => ok(okBody({ now: NOW + 41_280, pcLastSeen: NOW + 41_280 })));
      await mount();
      expect(stub()).toHaveAttribute("data-night", "false");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(stub()).toHaveAttribute("data-night", "true");
    });

    it("sends the shuttle away while the away team works and brings it back when idle", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody()));
      fetchMock.mockImplementationOnce(() =>
        ok(okBody({ stations: { "away-team": idle({ status: "working", count: 3 }) } })),
      );
      fetchMock.mockImplementationOnce(() =>
        ok(okBody({ stations: { "away-team": idle({ status: "waiting", count: 1 }) } })),
      );
      fetchMock.mockImplementation(() => ok(okBody({ stations: { "away-team": idle() } })));
      await mount();
      expect(stub()).toHaveAttribute("data-shuttle", "parked");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(stub()).toHaveAttribute("data-shuttle", "away");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(stub()).toHaveAttribute("data-shuttle", "away");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(stub()).toHaveAttribute("data-shuttle", "parked");
    });

    it("tells the ship who finished, once per finish", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody()));
      fetchMock.mockImplementation(() => ok(okBody({ stations: { captain: idle() }, log: finishedBy("captain") })));
      await mount();
      expect(stub()).toHaveAttribute("data-cheers", "{}");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(stub()).toHaveAttribute("data-cheers", JSON.stringify({ captain: 1 }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(9000);
      });
      expect(stub()).toHaveAttribute("data-cheers", JSON.stringify({ captain: 1 }));
    });

    it("hides the mission toast in film mode", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody()));
      fetchMock.mockImplementation(() => ok(okBody({ stations: { captain: idle() }, log: finishedBy("captain") })));
      await mount();
      fireEvent.click(screen.getByRole("button", { name: "Film mode" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(screen.queryByText("Mission complete: Captain's chair")).not.toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.getByText("Mission complete: Captain's chair")).toBeInTheDocument();
    });

    it("switches to the 2D deck for the rest of the visit when the WebGL context is lost", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      fireEvent.click(screen.getByRole("button", { name: "Lose context" }));
      expect(screen.queryByTestId("world")).not.toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Stations" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Film mode" })).not.toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(screen.queryByTestId("world")).not.toBeInTheDocument();
    });

    it("falls back to the 2D deck when the world fails to start", async () => {
      world.fail = true;
      const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      expect(screen.getByRole("region", { name: "Stations" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Pricing, south: At rest" })).toBeInTheDocument();
      quiet.mockRestore();
    });

    it("uses the 2D deck when the visitor prefers reduced motion", async () => {
      const original = window.matchMedia;
      window.matchMedia = ((query: string) => ({
        ...original(query),
        matches: query.includes("prefers-reduced-motion"),
      })) as typeof window.matchMedia;
      try {
        fetchMock.mockImplementation(() => ok(deckBody()));
        await mount();
        expect(screen.queryByTestId("world")).not.toBeInTheDocument();
        expect(screen.getByRole("region", { name: "Stations" })).toBeInTheDocument();
      } finally {
        window.matchMedia = original;
      }
    });
  });

  describe("ship sound", () => {
    const working = (key: string) => ({ [key]: idle({ status: "working", label: "reading", count: 1 }) });
    const waiting = (key: string) => ({ [key]: idle({ status: "waiting", count: 1, lastActivity: NOW }) });
    const toggle = () => screen.getByRole("button", { name: "Ship sound" });
    /** Frequencies of every oscillator started so far on the page's context. */
    const heard = () => lastContext().started().map((o) => o.frequency.value);

    async function poll() {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
    }

    /** Run a gesture, then let the context's resume() settle. */
    async function gesture(fire: () => void) {
      await act(async () => {
        fire();
        await vi.advanceTimersByTimeAsync(0);
      });
    }

    const press = () => gesture(() => fireEvent.click(toggle()));

    beforeEach(() => {
      vi.mocked(canUseWebGL).mockReturnValue(true);
      stubAudio();
      window.localStorage.clear();
    });

    afterEach(() => {
      vi.mocked(canUseWebGL).mockReturnValue(false);
      window.localStorage.clear();
    });

    it("is off with no AudioContext until the owner turns it on", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      expect(toggle()).toHaveAttribute("aria-pressed", "false");
      expect(MockAudioContext.instances).toHaveLength(0);
      await poll();
      expect(MockAudioContext.instances).toHaveLength(0);
    });

    it("also shows the toggle on the 2D deck", async () => {
      vi.mocked(canUseWebGL).mockReturnValue(false);
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      expect(toggle()).toHaveAttribute("aria-pressed", "false");
    });

    it("creates the context and starts the hum on the toggle click", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      await press();
      expect(MockAudioContext.instances).toHaveLength(1);
      expect(lastContext().resume).toHaveBeenCalled();
      expect(heard().filter((f) => f >= 40 && f <= 80).length).toBeGreaterThanOrEqual(2);
      expect(toggle()).toHaveAttribute("aria-pressed", "true");
    });

    it("remembers the choice on this device", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      await press();
      expect(window.localStorage.getItem("bridge-sound")).toBe("on");
      await press();
      expect(window.localStorage.getItem("bridge-sound")).toBe("off");
    });

    it("suspends when the toggle goes off and plays nothing after", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody({ stations: working("captain") })));
      fetchMock.mockImplementation(() => ok(okBody({ stations: { captain: idle() }, log: finishedBy("captain") })));
      await mount();
      await press();
      await press();
      expect(lastContext().suspend).toHaveBeenCalled();
      expect(toggle()).toHaveAttribute("aria-pressed", "false");
      const before = heard().length;
      await poll();
      expect(heard().length).toBe(before);
    });

    it("turns back on with the same context", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      await press();
      await press();
      await press();
      expect(MockAudioContext.instances).toHaveLength(1);
      expect(lastContext().resume).toHaveBeenCalledTimes(2);
    });

    it("suspends while the tab is hidden and resumes when it is visible again", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      await press();
      const ctx = lastContext();
      setHidden(true);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(ctx.suspend).toHaveBeenCalled();
      expect(ctx.state).toBe("suspended");
      setHidden(false);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(ctx.resume).toHaveBeenCalledTimes(2);
      expect(ctx.state).toBe("running");
    });

    it("stays suspended when the tab becomes visible with the sound off", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      await press();
      await press();
      const ctx = lastContext();
      setHidden(true);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      setHidden(false);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(ctx.resume).toHaveBeenCalledTimes(1);
      expect(ctx.state).toBe("suspended");
    });

    it("chimes on a mission complete and not on first load", async () => {
      fetchMock.mockImplementationOnce(() => ok(deckBody()));
      fetchMock.mockImplementationOnce(() => ok(okBody({ stations: working("captain") })));
      fetchMock.mockImplementation(() => ok(okBody({ stations: { captain: idle() }, log: finishedBy("captain") })));
      await mount();
      await press();
      expect(heard()).not.toContain(1047);
      await poll();
      expect(heard()).not.toContain(1047);
      await poll();
      expect(heard().filter((f) => f === 1047)).toHaveLength(1);
      await poll();
      expect(heard().filter((f) => f === 1047)).toHaveLength(1);
    });

    it("chimes once for a poll that finishes several stations", async () => {
      fetchMock.mockImplementationOnce(() =>
        ok(okBody({ stations: { ...working("captain"), ...working("social") } })),
      );
      fetchMock.mockImplementation(() =>
        ok(okBody({ stations: { captain: idle(), social: idle() }, log: finishedBy("captain", "social") })),
      );
      await mount();
      await press();
      await poll();
      expect(heard().filter((f) => f === 1047)).toHaveLength(1);
    });

    it("plays no chime while the sound is off", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody({ stations: working("captain") })));
      fetchMock.mockImplementation(() => ok(okBody({ stations: { captain: idle() }, log: finishedBy("captain") })));
      await mount();
      await poll();
      expect(MockAudioContext.instances).toHaveLength(0);
    });

    it("sounds the alert when a station newly needs you, once per transition", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody({ stations: working("captain") })));
      fetchMock.mockImplementation(() =>
        ok(okBody({ stations: { ...working("captain"), ...waiting("social") } })),
      );
      await mount();
      await press();
      expect(heard()).not.toContain(622);
      await poll();
      expect(heard().filter((f) => f === 622)).toHaveLength(1);
      await poll();
      await poll();
      expect(heard().filter((f) => f === 622)).toHaveLength(1);
    });

    it("alerts again when a station that stopped waiting needs you again", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody({ stations: waiting("social") })));
      fetchMock.mockImplementationOnce(() => ok(okBody({ stations: working("social") })));
      fetchMock.mockImplementation(() => ok(okBody({ stations: waiting("social") })));
      await mount();
      await press();
      // Already waiting on first load: no alert.
      expect(heard()).not.toContain(622);
      await poll();
      await poll();
      expect(heard().filter((f) => f === 622)).toHaveLength(1);
    });

    it("does not alert for a station that was already waiting when the page opened", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      await press();
      await poll();
      expect(heard()).not.toContain(622);
    });

    it("does not alert again after a failed poll in between", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody({ stations: waiting("social") })));
      fetchMock.mockImplementationOnce(() => failed());
      fetchMock.mockImplementation(() => ok(okBody({ stations: waiting("social") })));
      await mount();
      await press();
      await poll();
      await poll();
      expect(heard()).not.toContain(622);
    });

    it("keeps the sound going in film mode, with the toggle hidden", async () => {
      fetchMock.mockImplementationOnce(() => ok(okBody({ stations: working("captain") })));
      fetchMock.mockImplementation(() => ok(okBody({ stations: { captain: idle() }, log: finishedBy("captain") })));
      await mount();
      await press();
      fireEvent.click(screen.getByRole("button", { name: "Film mode" }));
      expect(screen.queryByRole("button", { name: "Ship sound" })).not.toBeInTheDocument();
      expect(lastContext().suspend).not.toHaveBeenCalled();
      await poll();
      expect(heard().filter((f) => f === 1047)).toHaveLength(1);
      fireEvent.keyDown(document, { key: "Escape" });
      expect(toggle()).toHaveAttribute("aria-pressed", "true");
    });

    it("waits for a first gesture when the stored choice is on", async () => {
      window.localStorage.setItem("bridge-sound", "on");
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      expect(toggle()).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByText("Click to start")).toBeInTheDocument();
      expect(MockAudioContext.instances).toHaveLength(0);
      await poll();
      expect(MockAudioContext.instances).toHaveLength(0);
      await gesture(() => fireEvent.pointerDown(document.body));
      expect(MockAudioContext.instances).toHaveLength(1);
      expect(lastContext().resume).toHaveBeenCalled();
      expect(screen.queryByText("Click to start")).not.toBeInTheDocument();
      expect(toggle()).toHaveAttribute("aria-pressed", "true");
      // Later gestures do not make another context.
      await gesture(() => fireEvent.pointerDown(document.body));
      await gesture(() => fireEvent.keyDown(document, { key: "a" }));
      expect(MockAudioContext.instances).toHaveLength(1);
    });

    it("keeps waiting after a touch pointerdown that is no activation, and starts on the pointerup", async () => {
      window.localStorage.setItem("bridge-sound", "on");
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      MockAudioContext.activated = false;
      await gesture(() => fireEvent.pointerDown(document.body, { pointerType: "touch" }));
      expect(MockAudioContext.instances).toHaveLength(1);
      expect(lastContext().state).toBe("suspended");
      expect(screen.getByText("Click to start")).toBeInTheDocument();
      MockAudioContext.activated = true;
      await gesture(() => fireEvent.pointerUp(document.body, { pointerType: "touch" }));
      expect(lastContext().state).toBe("running");
      expect(screen.queryByText("Click to start")).not.toBeInTheDocument();
      expect(MockAudioContext.instances).toHaveLength(1);
    });

    it("keeps waiting after a key press that is no activation", async () => {
      window.localStorage.setItem("bridge-sound", "on");
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      MockAudioContext.activated = false;
      await gesture(() => fireEvent.keyDown(document, { key: "Escape" }));
      expect(lastContext().state).toBe("suspended");
      expect(screen.getByText("Click to start")).toBeInTheDocument();
      MockAudioContext.activated = true;
      await gesture(() => fireEvent.keyDown(document, { key: "a" }));
      expect(lastContext().state).toBe("running");
      expect(screen.queryByText("Click to start")).not.toBeInTheDocument();
    });

    it("shows the hint when a click on the toggle could not start the audio", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      MockAudioContext.activated = false;
      await gesture(() => fireEvent.click(toggle()));
      expect(toggle()).toHaveAttribute("aria-pressed", "true");
      expect(screen.queryByText("Click to start")).not.toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(screen.getByText("Click to start")).toBeInTheDocument();
      MockAudioContext.activated = true;
      await gesture(() => fireEvent.pointerUp(document.body));
      expect(lastContext().state).toBe("running");
      expect(screen.queryByText("Click to start")).not.toBeInTheDocument();
    });

    it("starts from a key press too", async () => {
      window.localStorage.setItem("bridge-sound", "on");
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      await gesture(() => fireEvent.keyDown(document, { key: "a" }));
      expect(MockAudioContext.instances).toHaveLength(1);
    });

    it("starts the stored sound from the toggle itself, and the next press turns it off", async () => {
      window.localStorage.setItem("bridge-sound", "on");
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      fireEvent.pointerDown(toggle());
      expect(MockAudioContext.instances).toHaveLength(0);
      await press();
      expect(MockAudioContext.instances).toHaveLength(1);
      expect(lastContext().state).toBe("running");
      expect(toggle()).toHaveAttribute("aria-pressed", "true");
      expect(screen.queryByText("Click to start")).not.toBeInTheDocument();
      await press();
      expect(toggle()).toHaveAttribute("aria-pressed", "false");
      expect(window.localStorage.getItem("bridge-sound")).toBe("off");
      expect(lastContext().state).toBe("suspended");
    });

    it("a second press turns a stored sound off when the first could not start it", async () => {
      window.localStorage.setItem("bridge-sound", "on");
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      MockAudioContext.activated = false;
      await press();
      expect(toggle()).toHaveAttribute("aria-pressed", "true");
      await press();
      expect(toggle()).toHaveAttribute("aria-pressed", "false");
      expect(screen.queryByText("Click to start")).not.toBeInTheDocument();
    });

    it("does not flash the hint while a click turns the sound on", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      await mount();
      fireEvent.click(toggle());
      expect(toggle()).toHaveAttribute("aria-pressed", "true");
      expect(screen.queryByText("Click to start")).not.toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(screen.queryByText("Click to start")).not.toBeInTheDocument();
    });

    it("says tap on a touch screen", async () => {
      const fine = window.matchMedia;
      window.matchMedia = ((query: string) => ({ ...fine(query), matches: query === "(pointer: coarse)" })) as typeof window.matchMedia;
      try {
        window.localStorage.setItem("bridge-sound", "on");
        fetchMock.mockImplementation(() => ok(deckBody()));
        await mount();
        expect(screen.getByText("Tap to start")).toBeInTheDocument();
      } finally {
        window.matchMedia = fine;
      }
    });

    it("closes the context when the page goes away", async () => {
      fetchMock.mockImplementation(() => ok(deckBody()));
      const { unmount } = render(<App />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      await press();
      const ctx = lastContext();
      unmount();
      expect(ctx.close).toHaveBeenCalled();
    });

    it("still works when storage is blocked", async () => {
      const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("blocked");
      });
      const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("blocked");
      });
      try {
        fetchMock.mockImplementation(() => ok(deckBody()));
        await mount();
        expect(toggle()).toHaveAttribute("aria-pressed", "false");
        await press();
        expect(toggle()).toHaveAttribute("aria-pressed", "true");
        expect(MockAudioContext.instances).toHaveLength(1);
      } finally {
        get.mockRestore();
        set.mockRestore();
      }
    });
  });
});
