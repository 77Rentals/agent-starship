import { demoState } from "./demo";
import type { BridgeState } from "./types";

export type BridgeResult =
  | { kind: "ok"; state: BridgeState }
  | { kind: "error" };

/** Reads the bridge. There is no server: the demo is worked out here, from the current second. */
export async function fetchBridge(): Promise<BridgeResult> {
  return { kind: "ok", state: demoState(Math.floor(Date.now() / 1000)) };
}
