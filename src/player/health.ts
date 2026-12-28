import type { WatchStream } from "../../shared/types";
import { accountRequest } from "../core/account";
import { client } from "../core/platform";
import { recordStall } from "./selection";

export function health() {
  let previous: WatchStream | undefined;
  let since = 0;
  let mode: "watched" | "buffered" | null = null;
  let failed = false;
  function report(stream: WatchStream, event: string, ms = 0) {
    if (stream.id < 1) return;
    void accountRequest("metric", { stream: stream.id, platform: client, event, ms: Math.round(ms) }).catch(
      () => {},
    );
  }
  function boundary(next: typeof mode) {
    const now = performance.now();
    if (previous && mode && now > since) report(previous, mode, now - since);
    since = now;
    mode = next;
  }
  return {
    metric(stream: WatchStream, event: string, ms = 0) {
      boundary(null);
      previous = stream;
      report(stream, event, ms);
      if (event === "failed" || event === "interrupted") failed = false;
      if (event === "started") {
        if (failed) report(stream, "recovered");
        failed = false;
        boundary("watched");
      }
      if (event === "stall") {
        recordStall(stream);
        boundary("buffered");
      }
    },
    fallback() {
      if (previous) {
        failed = true;
        report(previous, "fallback");
      }
    },
    tick() {
      if (mode && performance.now() - since >= 60000) boundary(mode);
    },
    pause() {
      boundary(null);
    },
    play() {
      if (previous && mode !== "watched") boundary("watched");
    },
    reset() {
      boundary(null);
      previous = undefined;
      failed = false;
    },
  };
}
