import { applyProgress, partKey, resumeFrom, titleKey, type WatchRecord, type ProgressEdit } from "../shared/history";
import type { TitleSummary } from "../shared/types";

type Profile = { id: string; name: string };
type Account = { id: string; kids: string | null; adult: number };
type Row = { value: string; revision: number };
const json = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const positive = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
const text = (v: unknown) => typeof v === "string" ? v : null;

function selection(body: Record<string, unknown>) {
  const { id, mediaType, season, episode } = body;
  if (!positive(id)) return;
  if (mediaType === "movie") return { id, mediaType, season: null, episode: null } as const;
  if (mediaType === "tv" && positive(season) && positive(episode)) return { id, mediaType, season, episode } as const;
}

function progress(body: Record<string, unknown>): ProgressEdit | undefined {
  const choice = selection(body);
  const { position, duration, item, seasons } = body;
  if (!choice || !item || typeof item !== "object" || typeof position !== "number" ||
      !Number.isFinite(position) || position < 0 || !positive(duration) || duration > 864000) return;
  const src = item as Partial<TitleSummary>;
  if (!text(src.title)?.trim()) return;
  const { mediaType, id, season, episode } = choice;
  return {
    item: { mediaType, id, title: src.title!, overview: text(src.overview) ?? "", year: text(src.year),
      posterPath: text(src.posterPath), backdropPath: text(src.backdropPath),
      voteAverage: typeof src.voteAverage === "number" ? src.voteAverage : 0,
      genres: Array.isArray(src.genres) ? src.genres.filter(g => typeof g === "string") : [] },
    position: Math.min(position, duration), duration, season, episode, updatedAt: Date.now(),
    seasons: Array.isArray(seasons) ? seasons.filter(s => positive(s?.number) && positive(s?.episodes))
      .map(({number, episodes}) => ({number, episodes})).sort((a,b) => a.number - b.number) : [],
  };
}

// A TV submits a single playhead. Never replace a profile snapshot obtained before playback.
export async function tvHistory(db: D1Database, account: Account, body: Record<string, unknown>) {
  const read = (field: string) => db.prepare("SELECT value,revision FROM viewer_data WHERE account_id=? AND field=?")
    .bind(account.id, field).first<Row>();
  const saved = JSON.parse((await read("profiles"))?.value ?? "null") as Profile[] | null;
  const child = account.kids && !account.adult ? account.kids : null;
  const profiles = (saved ?? [{id: "main", name: "Me"}]).filter(p => !child || p.id === child)
    .map(({id, name}) => ({id, name}));
  const profile = body.profile ?? profiles[0]?.id;
  if (!profile || !profiles.some(p => p.id === profile)) return json({error: "Choose an available profile."}, 403);
  const field = profile === "main" ? "progress" : profile + ":progress";
  const edit = body.mode === "save" ? progress(body) : undefined;
  if (body.mode === "save" && (!edit || !body.profile)) return json({error: "Invalid progress."}, 400);
  if (child && edit) {
    const allowed = await db.prepare(`SELECT 1 FROM family, json_each(family.allowed)
      WHERE account_id=? AND kids=? AND json_each.value=?`)
      .bind(account.id, child, titleKey(edit.item.mediaType, edit.item.id)).first();
    if (!allowed) return json({error: "This title needs parental approval."}, 403);
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await read(field);
    const history: Record<string, WatchRecord> = JSON.parse(row?.value ?? "null") ?? {};
    if (edit) {
      const next = applyProgress(history, edit);
      if (!next) return json({});
      const value = JSON.stringify(next);
      const written = row
        ? await db.prepare("UPDATE viewer_data SET value=?,revision=revision+1 WHERE account_id=? AND field=? AND revision=? RETURNING revision")
            .bind(value, account.id, field, row.revision).first()
        : await db.prepare("INSERT INTO viewer_data VALUES (?,?,?,1) ON CONFLICT DO NOTHING RETURNING revision")
            .bind(account.id, field, value).first();
      if (written) return json({});
      continue;
    }
    if (body.mode === "resume") {
      const part = selection(body);
      if (!part) return json({error: "Choose a title."}, 400);
      const point = history[titleKey(part.mediaType, part.id)]?.parts?.[partKey(part.season, part.episode)];
      const key = [part.mediaType, part.id, part.season, part.episode].join(":");
      const saved = await read(profile === "main" ? "markers" : profile + ":markers");
      const manual = JSON.parse(saved?.value ?? "null")?.[key];
      const ms = (time: unknown) => typeof time === "number" && time > 0 && time <= 864000 ? Math.round(time * 1000) : 0;
      const markers = manual ? { start: ms(manual.start), end: ms(manual.end), credits: ms(manual.credits) } : undefined;
      return json({position: point && !point.done ? point.position : 0, markers});
    }
    const watching = [], finished = [];
    for (const record of Object.values(history).filter(r => r?.item && r.parts && Array.isArray(r.seasons))
      .sort((a,b) => b.updatedAt - a.updatedAt)) {
      const point = resumeFrom(record);
      if (point) watching.push({...record.item, resumeSeason: point.season, resumeEpisode: point.episode, resumePosition: point.position});
      else finished.push(record.item);
    }
    const rows = [{id:"continue", title:"Continue Watching", items: watching},
      {id:"finished", title:"Watched", items: finished}].filter(row => row.items.length);
    return json({profiles, profile, rows});
  }
  return json({error: "History changed. Try again."}, 409);
}
