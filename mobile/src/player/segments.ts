import { useEffect, useState } from "react";
import { loadSegments, type Segment } from "#web/player/segments";
import { episodeKey } from "#web/player/episodes";
import { online } from "@/core/platform";
import type { PlayRequest } from "./controller";

// The request is memoized by the player. Discard a previous episode's ranges even
// during the render before React runs the old effect's cleanup.
export function useSegments(request: PlayRequest | null, duration: number, source: number | string) {
  const runtime = Math.round(duration);
  const key = request && episodeKey(request) + ":" + source + ":" + runtime;
  const [automatic, setAutomatic] = useState<{ key: string; ranges: Segment[] }>();
  useEffect(() => {
    if (!request || !key || !online() || !Number.isFinite(runtime) || runtime <= 0) return;
    const controller = new AbortController();
    void loadSegments(request, runtime, controller.signal, ranges => setAutomatic({ key, ranges }));
    return () => controller.abort();
  }, [request, runtime, key]);
  return automatic?.key === key ? automatic.ranges : undefined;
}
