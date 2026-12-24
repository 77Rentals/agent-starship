import { vi } from "vitest";

/** A recording stand-in for the Web Audio nodes the ship sound uses. */
export class MockParam {
  value = 0;
  setValueAtTime = vi.fn();
  linearRampToValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
  setTargetAtTime = vi.fn();
  cancelScheduledValues = vi.fn();
}

export class MockNode {
  frequency = new MockParam();
  gain = new MockParam();
  Q = new MockParam();
  pan = new MockParam();
  type = "";
  onended: (() => void) | null = null;
  connect = vi.fn((target: unknown) => target);
  disconnect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
  constructor(public kind: string) {}
}

export class MockAudioContext {
  static instances: MockAudioContext[] = [];
  /** Like a browser: resume() only takes effect once the page has had an activating gesture. */
  static activated = true;
  state: "suspended" | "running" | "closed" = "suspended";
  currentTime = 0;
  destination = new MockNode("destination");
  nodes: MockNode[] = [];
  resume = vi.fn(() => {
    if (this.state !== "closed" && MockAudioContext.activated) this.state = "running";
    return Promise.resolve();
  });
  suspend = vi.fn(() => {
    if (this.state !== "closed") this.state = "suspended";
    return Promise.resolve();
  });
  close = vi.fn(() => {
    this.state = "closed";
    return Promise.resolve();
  });
  constructor() {
    MockAudioContext.instances.push(this);
  }
  private make(kind: string) {
    const node = new MockNode(kind);
    this.nodes.push(node);
    return node;
  }
  createOscillator = () => this.make("oscillator");
  createGain = () => this.make("gain");
  createBiquadFilter = () => this.make("filter");
  createStereoPanner = () => this.make("panner");
  /** Oscillators that were started (the hum and any beeps or tones). */
  started() {
    return this.nodes.filter((n) => n.kind === "oscillator" && n.start.mock.calls.length > 0);
  }
}

export function stubAudio() {
  MockAudioContext.instances = [];
  MockAudioContext.activated = true;
  vi.stubGlobal("AudioContext", MockAudioContext);
  return MockAudioContext;
}

export const lastContext = () => MockAudioContext.instances[MockAudioContext.instances.length - 1];
