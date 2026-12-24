export type ShipSound = {
  /** Resume the context, start the hum (once) and schedule the console beeps. */
  start(): void;
  /** Suspend the context and stop scheduling beeps. */
  stop(): void;
  beep(): void;
  /** Mission complete: three rising bell notes. */
  chime(): void;
  /** Someone needs you: a soft two-tone. */
  alert(): void;
  /** True while started and the browser has let the context run. */
  running(): boolean;
  /** Call back when running() may have changed (a resume that took effect, a stop). Returns an unsubscribe. */
  onChange(listener: () => void): () => void;
  /** Stop everything and close the context. */
  dispose(): void;
};

// Levels are deliberately low: the page may play for hours.
const HUM_LEVEL = 0.04;
const EVENT_LEVEL = 0.12;
const BEEP_MIN_MS = 8000;
const BEEP_SPAN_MS = 12000;
const BEEP_PITCHES = [740, 880, 988, 1175, 1319];
const CHIME_NOTES = [659, 784, 1047];
const ALERT_NOTES = [784, 622];

type AudioCtor = new () => AudioContext;

function audioCtor(): AudioCtor | undefined {
  const g = globalThis as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  return g.AudioContext ?? g.webkitAudioContext;
}

const settle = (p: Promise<void> | undefined) => void p?.catch(() => {});

/**
 * The ship's soundscape, synthesized with Web Audio (no audio files). The AudioContext is made
 * here, so call this from a user gesture. Without Web Audio every method does nothing.
 */
export function createShipSound(): ShipSound {
  let ctx: AudioContext | null = null;
  try {
    const Ctor = audioCtor();
    ctx = Ctor ? new Ctor() : null;
  } catch {
    ctx = null;
  }

  let playing = false;
  let disposed = false;
  let humNodes: AudioNode[] | null = null;
  let humOscillators: OscillatorNode[] = [];
  let events: GainNode | null = null;
  let beepTimer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());
  if (ctx) ctx.onstatechange = notify;

  const ready = () => ctx !== null && !disposed && ctx.state !== "closed";

  function buildHum(c: AudioContext) {
    const bus = c.createGain();
    bus.gain.setValueAtTime(0, c.currentTime);
    bus.gain.linearRampToValueAtTime(HUM_LEVEL, c.currentTime + 3);
    bus.connect(c.destination);

    const lowpass = c.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 160;
    lowpass.Q.value = 0.7;
    lowpass.connect(bus);

    // Two detuned oscillators beat slowly against each other.
    const oscillators = [55, 55.7].map((hz) => {
      const osc = c.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = hz;
      osc.connect(lowpass);
      return osc;
    });

    const lfo = c.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 0.07;
    const depth = c.createGain();
    depth.gain.value = HUM_LEVEL * 0.35;
    lfo.connect(depth);
    depth.connect(bus.gain);

    events = c.createGain();
    events.gain.value = EVENT_LEVEL;
    events.connect(c.destination);

    humOscillators = [...oscillators, lfo];
    humNodes = [bus, lowpass, depth, events];
    for (const o of humOscillators) o.start();
  }

  /** One enveloped tone into the event bus; its nodes disconnect themselves when it ends. */
  function tone(c: AudioContext, hz: number, at: number, dur: number, peak: number, type: OscillatorType, pan = 0) {
    if (!events) return;
    const t = c.currentTime + at;
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.value = hz;
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(env);
    const nodes: AudioNode[] = [osc, env];
    let out: AudioNode = env;
    if (pan !== 0 && typeof c.createStereoPanner === "function") {
      const panner = c.createStereoPanner();
      panner.pan.value = pan;
      env.connect(panner);
      nodes.push(panner);
      out = panner;
    }
    out.connect(events);
    osc.onended = () => nodes.forEach((n) => n.disconnect());
    osc.start(t);
    osc.stop(t + dur);
  }

  // Tones are timed on the context clock, which stands still while suspended: anything scheduled
  // then would all play at once on resume, so nothing is scheduled until it really runs.
  const active = () => playing && ready() && events !== null && ctx?.state === "running";

  function beep() {
    if (!active() || !ctx) return;
    const hz = BEEP_PITCHES[Math.floor(Math.random() * BEEP_PITCHES.length)];
    tone(ctx, hz, 0, 0.1, 0.35, Math.random() < 0.5 ? "sine" : "triangle", (Math.random() * 2 - 1) * 0.5);
  }

  function scheduleBeep() {
    beepTimer = setTimeout(() => {
      beep();
      scheduleBeep();
    }, BEEP_MIN_MS + Math.random() * BEEP_SPAN_MS);
  }

  return {
    start() {
      if (!ready() || !ctx) return;
      playing = true;
      if (!humNodes) buildHum(ctx);
      // Before a user gesture the browser leaves the context suspended; the caller starts again on the next one.
      ctx.resume().then(notify, () => {});
      if (beepTimer === undefined) scheduleBeep();
    },
    stop() {
      playing = false;
      clearTimeout(beepTimer);
      beepTimer = undefined;
      if (ready() && ctx) settle(ctx.suspend());
      notify();
    },
    beep,
    chime() {
      if (!active() || !ctx) return;
      CHIME_NOTES.forEach((hz, i) => tone(ctx!, hz, i * 0.15, 1.4, 0.5, "sine"));
      // A quiet, quickly fading upper partial gives the bell its ring.
      CHIME_NOTES.forEach((hz, i) => tone(ctx!, hz * 2.76, i * 0.15, 0.5, 0.08, "sine"));
    },
    alert() {
      if (!active() || !ctx) return;
      ALERT_NOTES.forEach((hz, i) => tone(ctx!, hz, i * 0.24, 0.55, 0.4, "sine"));
    },
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    running() {
      return playing && ready() && ctx?.state === "running";
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      listeners.clear();
      playing = false;
      clearTimeout(beepTimer);
      beepTimer = undefined;
      for (const o of humOscillators) {
        try {
          o.stop();
        } catch {
          // Already stopped.
        }
      }
      humOscillators.forEach((o) => o.disconnect());
      humNodes?.forEach((n) => n.disconnect());
      humOscillators = [];
      humNodes = null;
      events = null;
      if (ctx && ctx.state !== "closed") settle(ctx.close());
    },
  };
}
