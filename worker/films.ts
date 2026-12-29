import index from "./films.json";
import { getJson } from "./http";
import type { Candidate } from "./providers";

export type FilmProvider = "commons" | "archive" | "blender";
const films: Record<number, { commons: string; archive?: string; minutes?: number }> = index;

// TMDB movie ID -> video.blender.org video ID in the blender_open_movies channel.
// Match individual films so trailers and making-of videos cannot enter the results.
const blender: Record<number, number> = {
  9761: 55,     // Elephants Dream
  10378: 56,    // Big Buck Bunny
  45745: 52,    // Sintel
  133701: 53,   // Tears of Steel
  253774: 51,   // Caminandes 2
  406956: 48,   // Caminandes 3
  593048: 23488, // Spring
  891761: 35054, // Sprite Fright
};

export function filmAvailable(source: FilmProvider, id: number): boolean {
  return source === "blender" ? !!blender[id] : !!films[id]?.[source];
}

const headers = { "User-Agent": "Streluxe/0.1 (https://github.com/gccody/streluxe)" };
const options = { retries: 1, timeoutMs: 6_000 };

export async function resolveFilm(source: FilmProvider, id: number, provider: string): Promise<Candidate[]> {
  if (!filmAvailable(source, id)) return [];
  const base = { source, provider, headers };
  if (source === "blender") {
    // The Sunflower re-render is distributed separately from PeerTube.
    const extras: Candidate[] = id === 10378 ? [{
      ...base, label: "Sunflower · 30 fps", formatHint: "mp4", hintQuality: 2160,
      url: "https://distribution.bbb3d.renderfarming.net/video/mp4/bbb_sunflower_2160p_30fps_normal.mp4",
    }] : [];
    const video = await getJson<{
      channel: { name: string };
      files: { fileUrl: string; height: number; hasVideo: boolean }[];
    }>(`https://video.blender.org/api/v1/videos/${blender[id]}`, headers, options).catch(error => {
      if (!extras.length) throw error;
      return null;
    });
    if (video?.channel?.name !== "blender_open_movies" || !Array.isArray(video.files)) return extras;
    const best = video.files.filter(file => file?.hasVideo && file.height > 0 &&
      /^https:\/\/video\.blender\.org\/object-storage\/web_videos\/[\w-]+\.mp4$/.test(file.fileUrl)
    ).sort((a, b) => b.height - a.height)[0];
    if (best) extras.push({
      ...base, label: "Blender Studio", url: best.fileUrl, formatHint: "mp4", hintQuality: best.height,
    });
    return extras;
  }

  const film = films[id]!;
  if (source === "commons") {
    const params = new URLSearchParams({
      action: "query", prop: "videoinfo", viprop: "url|size", titles: "File:" + film.commons,
      format: "json", formatversion: "2",
    });
    const info = await getJson<{
      query?: { pages?: { videoinfo?: { url: string; height: number }[] }[] };
    }>("https://commons.wikimedia.org/w/api.php?" + params, headers, options);
    const file = info.query?.pages?.[0]?.videoinfo?.[0];
    if (!file?.url || !(file.height > 0)) return [];
    const url = new URL(file.url);
    if (url.origin !== "https://upload.wikimedia.org" || url.username || url.password ||
        !/^\/wikipedia\/commons\/[a-f0-9]\/[a-f0-9]{2}\/[^/]+\.webm$/i.test(url.pathname)) return [];
    return [{ ...base, label: "Original", url: url.href, formatHint: "webm", hintQuality: file.height }];
  }

  if (!film.archive || !film.minutes) return [];
  const item = await getJson<{
    is_dark?: boolean;
    metadata?: { "access-restricted-item"?: string };
    files?: { name: string; height: string; length: string; private?: string }[];
  }>("https://archive.org/metadata/" + film.archive, headers, options);
  if (item.is_dark || item.metadata?.["access-restricted-item"] || !Array.isArray(item.files)) return [];
  // Reject split reels, clips and extras. Filenames sometimes advertise the
  // resolution of the original even when the MP4 derivative is much smaller.
  const seconds = film.minutes * 60;
  const best = item.files.filter(file => file && !file.private &&
    /^[^/\\]+\.mp4$/i.test(file.name) && Number(file.height) > 0 &&
    Number(file.length) >= seconds * 0.8 && Number(file.length) <= seconds * 1.2
  ).sort((a, b) => Number(b.height) - Number(a.height))[0];
  return best ? [{
    ...base, label: film.archive, formatHint: "mp4", hintQuality: Number(best.height),
    url: `https://archive.org/download/${film.archive}/${encodeURIComponent(best.name)}`,
  }] : [];
}
