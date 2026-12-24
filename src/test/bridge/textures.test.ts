import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nebulaTexture } from "@/bridge/world/textures";

/*
 * jsdom has no 2D canvas, so this stand-in records what is drawn and works out the alpha the
 * real canvas would hold at a point: radial gradients, filled circles and the composite mode.
 */
type Gradient = { x: number; y: number; r0: number; r1: number; stops: [number, number][] };
type Op = { op: string; alpha: number; fill: string | Gradient; rect?: number[]; circles?: number[][] };

const alphaOf = (color: string): number => {
  const m = /rgba\(([^)]+)\)/.exec(color);
  return m ? Number(m[1].split(",")[3]) : 1;
};

function gradientAlpha(g: Gradient, d: number): number {
  const t = Math.min(1, Math.max(0, (d - g.r0) / (g.r1 - g.r0)));
  const stops = [...g.stops].sort((a, b) => a[0] - b[0]);
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [o0, a0] = stops[i - 1];
    const [o1, a1] = stops[i];
    if (t <= o1) return a0 + ((a1 - a0) * (t - o0)) / (o1 - o0);
  }
  return stops[stops.length - 1][1];
}

function recorder() {
  const ops: Op[] = [];
  let path: number[][] = [];
  const state = { globalCompositeOperation: "source-over", globalAlpha: 1, fillStyle: "" as string | Gradient };
  const ctx = {
    ...state,
    createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) {
      expect([x0, y0]).toEqual([x1, y1]);
      const g: Gradient & { addColorStop: (o: number, c: string) => void } = {
        x: x0,
        y: y0,
        r0,
        r1,
        stops: [],
        addColorStop: (o, c) => g.stops.push([o, alphaOf(c)]),
      };
      return g;
    },
    fillRect(x: number, y: number, w: number, h: number) {
      ops.push({ op: ctx.globalCompositeOperation, alpha: ctx.globalAlpha, fill: ctx.fillStyle, rect: [x, y, w, h] });
    },
    beginPath() {
      path = [];
    },
    arc(x: number, y: number, r: number) {
      path.push([x, y, r]);
    },
    fill() {
      ops.push({ op: ctx.globalCompositeOperation, alpha: ctx.globalAlpha, fill: ctx.fillStyle, circles: path });
    },
  };
  const alphaAt = (px: number, py: number): number => {
    let a = 0;
    for (const o of ops) {
      let inside = true;
      if (o.rect) inside = px >= o.rect[0] && px <= o.rect[0] + o.rect[2] && py >= o.rect[1] && py <= o.rect[1] + o.rect[3];
      if (o.circles) inside = o.circles.some(([x, y, r]) => Math.hypot(px - x, py - y) <= r);
      const f = o.fill;
      const s = !inside ? 0 : (typeof f === "string" ? alphaOf(f) : gradientAlpha(f, Math.hypot(px - f.x, py - f.y))) * o.alpha;
      if (o.op === "destination-in") a *= s;
      else a = s + a * (1 - s);
    }
    return a;
  };
  const proxy = new Proxy(ctx, {
    get: (t, k) => (k in t ? t[k as keyof typeof t] : () => {}),
    set: (t, k, v) => Object.assign(t, { [k]: v }) !== null,
  });
  return { ctx: proxy, alphaAt, ops };
}

describe("nebulaTexture", () => {
  let drawn: ReturnType<typeof recorder>[] = [];

  beforeEach(() => {
    drawn = [];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
      const r = recorder();
      drawn.push(r);
      return r.ctx as unknown as CanvasRenderingContext2D;
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it("fades to nothing at the canvas border, so the flyby plane shows no hard edge", () => {
    for (const variant of [0, 1, 2]) {
      const texture = nebulaTexture(variant);
      const { alphaAt } = drawn[drawn.length - 1];
      const S = (texture.image as HTMLCanvasElement).width;
      let border = 0;
      for (let i = 0; i <= S; i += 4) {
        border = Math.max(border, alphaAt(i, 0.5), alphaAt(i, S - 0.5), alphaAt(0.5, i), alphaAt(S - 0.5, i));
      }
      expect(border).toBeLessThan(0.01);
      // The clouds are still there in the middle.
      expect(alphaAt(S / 2, S / 2)).toBeGreaterThan(0.3);
    }
  });

  it("goes back to normal drawing once the fade is applied", () => {
    nebulaTexture(3);
    const { ctx } = drawn[drawn.length - 1];
    expect(ctx.globalCompositeOperation).toBe("source-over");
  });
});
