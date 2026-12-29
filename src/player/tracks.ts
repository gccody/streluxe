/** The sound and subtitle tracks of a stream: what to call them, and which one the viewer would pick. */

/** What a stream says about a track. Either can be empty, or say nothing of use. */
export interface Track {
  label: string;
  language: string;
}

const languages = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });

/** "English" for "en" as well as "eng"; nothing for a code that stands for no language. */
function languageName(code: string): string {
  try {
    return languages.of(code.replaceAll("_", "-")) ?? "";
  } catch {
    return "";
  }
}

/** Labels like "audio_1", "Track 2" or "und" name nothing. */
const MEANINGLESS =
  /^(?:audio|sound|sub(?:title)?s?|captions?|text|track|stream|group|default|unknown|und|aac|[\d\W_])*$/i;
const CODE = /^[a-z]{2,3}(?:[-_]\w+)*$/;

/** The stream's own name for it, unless that is no name at all. */
function nameOf({ label, language }: Track): string {
  const text = label.trim();
  if (!MEANINGLESS.test(text) && !CODE.test(text)) return text;
  return languageName(text) || languageName(language);
}

/** What to call each of the tracks. No two get the same name. */
export function trackNames(tracks: Track[]): string[] {
  const seen = new Map<string, number>();
  return tracks.map((track, index) => {
    const name = nameOf(track) || `Track ${index + 1}`;
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name} ${count}`;
  });
}

/** One name for every way to write a language: "en", "eng", "en-US", or just "English". */
function languageOf({ label, language }: Track): string {
  const [base = ""] = language.split(/[-_]/);
  return languageName(base) || nameOf({ label, language: "" }) || label;
}

/** The track in the language the viewer picked before, and if possible the very same kind; -1 if there is none. */
export function closest(tracks: Track[], wanted: Track | null): number {
  if (!wanted) return -1;
  const language = languageOf(wanted);
  const same = tracks.filter((track) => languageOf(track) === language);
  const best =
    same.find((track) => track.label === wanted.label) ??
    same.find((track) => track.language === wanted.language) ??
    same[0];
  return best ? tracks.indexOf(best) : -1;
}

/** Keep dubbed add-on offers available without letting a higher advertised
 * resolution displace the original audio. Preserve quality order within each group. */
export function playbackOrder<T extends { source: string; label: string }>(streams: T[], wanted: Track | null): T[] {
  const preferred = wanted && languageOf(wanted);
  function rank(stream: T): number {
    if (!["masoko", "fenixflix", "kydra", "plavio", "punkflix"].includes(stream.source)) return 0;
    const audio = stream.label.match(/ · (Portuguese|German|Turkish|Hindi|Tamil|Telugu|Kannada|English)(?: \/ (English|Hindi))?$/);
    if (!audio) return 0;
    if (preferred && (audio[1] === preferred || audio[2] === preferred)) return -1;
    return audio[1] === "English" ? 0 : 1;
  }
  return streams.slice().sort((a, b) => rank(a) - rank(b));
}
