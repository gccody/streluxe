import { fetchTitle } from "./api";
import { collections, dismissedEpisode, partProgress, readList } from "./store";

export function followed() {
  return [
    ...new Set(
      [...readList(), ...Object.values(collections()).flatMap((c) => c.items)]
        .filter((t) => t.mediaType === "tv")
        .map((t) => t.id),
    ),
  ].join(",");
}
export interface Release {
  id: number;
  title: string;
  season: number;
  episode: number;
  code: string;
}
export async function releases(ids: string, stopped: () => boolean) {
  const queue = ids.split(",").filter(Boolean).map(Number);
  const results: Release[] = [];
  async function load() {
    while (!stopped() && queue.length) {
      const id = queue.shift()!;
      const show = await fetchTitle("tv", id).catch(() => null);
      const last = show?.lastAir;
      if (!last || !show) continue;
      const age = Date.now() - Date.parse(last.date + "T00:00:00");
      const code = "S" + last.season + " E" + last.episode;
      if (
        age >= 0 &&
        age < 14 * 86400000 &&
        dismissedEpisode(id) !== code &&
        !partProgress("tv", id, last.season, last.episode)?.done
      )
        results.push({ id, title: show.title, ...last, code });
    }
  }
  await Promise.all([load(), load(), load()]);
  return results;
}
