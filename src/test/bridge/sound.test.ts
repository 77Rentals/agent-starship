import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createShipSound } from "@/bridge/sound";
import { MockAudioContext, lastContext, stubAudio } from "./audioMock";

describe("ship sound", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    stubAudio();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("makes no AudioContext until the sound is created", () => {
    expect(MockAudioContext.instances).toHaveLength(0);
    createShipSound();
    expect(MockAudioContext.instances).toHaveLength(1);
  });

  it("start resumes the context and plays a low detuned hum", () => {
    const sound = createShipSound();
    sound.start();
    const ctx = lastContext();
    expect(ctx.resume).toHaveBeenCalled();
    const hum = ctx.started().filter((o) => o.frequency.value >= 40 && o.frequency.value <= 80);
    expect(hum.length).toBeGreaterThanOrEqual(2);
    expect(new Set(hum.map((o) => o.frequency.value)).size).toBeGreaterThanOrEqual(2);
    expect(ctx.nodes.some((n) => n.kind === "filter")).toBe(true);
    // The hum bus is quiet.
    const buses = ctx.nodes.filter((n) => n.kind === "gain").map((n) => n.gain.value);
    expect(Math.max(...buses)).toBeLessThanOrEqual(0.3);
  });

  it("starting twice does not add a second hum", () => {
    const sound = createShipSound();
    sound.start();
    const before = lastContext().started().length;
    sound.start();
    expect(lastContext().started().length).toBe(before);
  });

  it("stop suspends the context and silences the beeps", () => {
    const sound = createShipSound();
    sound.start();
    sound.stop();
    const ctx = lastContext();
    expect(ctx.suspend).toHaveBeenCalled();
    const count = ctx.started().length;
    vi.advanceTimersByTime(60_000);
    expect(ctx.started().length).toBe(count);
  });

  it("beeps on its own every 8 to 20 seconds with one timer", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const sound = createShipSound();
    sound.start();
    const ctx = lastContext();
    const base = ctx.started().length;
    vi.advanceTimersByTime(7_900);
    expect(ctx.started().length).toBe(base);
    vi.advanceTimersByTime(200);
    expect(ctx.started().length).toBe(base + 1);
    expect(vi.getTimerCount()).toBe(1);
    vi.mocked(Math.random).mockReturnValue(0.999);
    vi.advanceTimersByTime(20_000);
    expect(ctx.started().length).toBe(base + 2);
    vi.mocked(Math.random).mockRestore();
  });

  it("a beep is short and its nodes are released when it ends", () => {
    const sound = createShipSound();
    sound.start();
    const ctx = lastContext();
    const base = ctx.nodes.length;
    sound.beep();
    const fresh = ctx.nodes.slice(base);
    const osc = fresh.find((n) => n.kind === "oscillator")!;
    const stopAt = osc.stop.mock.calls[0][0] as number;
    expect(stopAt - ctx.currentTime).toBeGreaterThanOrEqual(0.05);
    expect(stopAt - ctx.currentTime).toBeLessThanOrEqual(0.15);
    expect(["sine", "triangle"]).toContain(osc.type);
    osc.onended?.();
    for (const node of fresh) expect(node.disconnect).toHaveBeenCalled();
  });

  it("the chime is three rising notes and the alert two tones, each released when done", () => {
    const sound = createShipSound();
    sound.start();
    const ctx = lastContext();
    const freqs = (play: () => void) => {
      const base = ctx.nodes.length;
      play();
      const osc = ctx.nodes.slice(base).filter((n) => n.kind === "oscillator");
      return osc;
    };
    const chimeOsc = freqs(() => sound.chime());
    // The three main notes rise.
    const mains = chimeOsc.filter((o) => o.type === "sine").map((o) => o.frequency.value);
    expect(mains.length).toBeGreaterThanOrEqual(3);
    const notes = mains.slice(0, 3);
    expect(notes[0]).toBeLessThan(notes[1]);
    expect(notes[1]).toBeLessThan(notes[2]);
    const alertOsc = freqs(() => sound.alert());
    expect(new Set(alertOsc.map((o) => o.frequency.value)).size).toBe(2);
    for (const o of [...chimeOsc, ...alertOsc]) {
      expect(o.start).toHaveBeenCalled();
      expect(o.stop).toHaveBeenCalled();
      o.onended?.();
      expect(o.disconnect).toHaveBeenCalled();
    }
  });

  it("does not play events while stopped or after dispose", () => {
    const sound = createShipSound();
    sound.start();
    sound.stop();
    const ctx = lastContext();
    const count = ctx.nodes.length;
    sound.chime();
    sound.alert();
    sound.beep();
    expect(ctx.nodes.length).toBe(count);
    sound.dispose();
    sound.start();
    sound.chime();
    expect(ctx.nodes.length).toBe(count);
  });

  it("dispose closes the context, stops the hum and clears the timer", () => {
    const sound = createShipSound();
    sound.start();
    const ctx = lastContext();
    const hum = ctx.started();
    sound.dispose();
    expect(ctx.close).toHaveBeenCalled();
    for (const o of hum) expect(o.stop).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports whether the context is running", () => {
    const sound = createShipSound();
    expect(sound.running()).toBe(false);
    sound.start();
    expect(sound.running()).toBe(true);
    sound.stop();
    expect(sound.running()).toBe(false);
  });

  it("stays not running while the browser holds the context, and starts on a later start()", async () => {
    MockAudioContext.activated = false;
    const sound = createShipSound();
    const changes = vi.fn();
    sound.onChange(changes);
    sound.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(sound.running()).toBe(false);
    MockAudioContext.activated = true;
    sound.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(sound.running()).toBe(true);
    expect(changes).toHaveBeenCalled();
    expect(lastContext().started().filter((o) => o.frequency.value < 80)).toHaveLength(3);
  });

  it("schedules no beeps or chimes while the browser holds the context, so none burst out on resume", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    MockAudioContext.activated = false;
    const sound = createShipSound();
    sound.start();
    await vi.advanceTimersByTimeAsync(0);
    const ctx = lastContext();
    expect(ctx.state).toBe("suspended");
    const count = ctx.nodes.length;
    sound.chime();
    sound.alert();
    sound.beep();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ctx.nodes.length).toBe(count);
    MockAudioContext.activated = true;
    sound.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.state).toBe("running");
    expect(ctx.nodes.length).toBe(count);
    // Once running, the beeps carry on as usual.
    await vi.advanceTimersByTimeAsync(8_100);
    expect(ctx.nodes.length).toBeGreaterThan(count);
    vi.mocked(Math.random).mockRestore();
  });

  it("start again keeps the one beep timer and tells listeners about a stop", () => {
    const sound = createShipSound();
    const changes = vi.fn();
    const off = sound.onChange(changes);
    sound.start();
    sound.start();
    expect(vi.getTimerCount()).toBe(1);
    sound.stop();
    expect(changes).toHaveBeenCalled();
    changes.mockClear();
    off();
    sound.start();
    sound.stop();
    expect(changes).not.toHaveBeenCalled();
  });

  it("copes with a browser that has no AudioContext", () => {
    vi.unstubAllGlobals();
    const sound = createShipSound();
    expect(() => {
      sound.start();
      sound.chime();
      sound.alert();
      sound.beep();
      sound.stop();
      sound.dispose();
    }).not.toThrow();
    expect(sound.running()).toBe(false);
  });
});
