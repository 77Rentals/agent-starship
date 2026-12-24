import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchBridge } from "@/bridge/api";
import { demoState } from "@/bridge/demo";

describe("fetchBridge", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("answers with the demo at the current whole second, without any request", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_780_000_000_750);
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    expect(await fetchBridge()).toEqual({ kind: "ok", state: demoState(1_780_000_000) });
    expect(request).not.toHaveBeenCalled();
  });
});
