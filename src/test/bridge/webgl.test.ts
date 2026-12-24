import { afterEach, describe, it, expect, vi } from "vitest";
import { canUseWebGL, onContextLoss } from "@/bridge/world/webgl";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("canUseWebGL", () => {
  it("is false when no context can be created", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(canUseWebGL()).toBe(false);
  });

  it("is false when creating a context throws", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(canUseWebGL()).toBe(false);
  });

  it("is true when a context comes back", () => {
    const fake = { getExtension: () => null } as unknown as RenderingContext;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fake);
    expect(canUseWebGL()).toBe(true);
  });
});

describe("onContextLoss", () => {
  const lossEvent = () => {
    const e = new Event("webglcontextlost", { cancelable: true });
    return e;
  };

  it("reports a loss while the world is on screen", () => {
    const lost = vi.fn();
    const e = lossEvent();
    onContextLoss(() => true, lost)(e);
    expect(lost).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(true);
  });

  it("stays quiet when the loss comes from the world being taken down", () => {
    const lost = vi.fn();
    onContextLoss(() => false, lost)(lossEvent());
    expect(lost).not.toHaveBeenCalled();
  });
});
