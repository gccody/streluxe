import { describe, expect, test } from "bun:test";
import { closest, playbackOrder, trackNames, type Track } from "../src/player/tracks";

const track = (label: string, language = ""): Track => ({ label, language });

describe("track names", () => {
  test("keep what the stream calls them", () => {
    expect(trackNames([track("English [CC]", "en"), track("Español", "es"), track("Director’s commentary", "en")])).toEqual([
      "English [CC]",
      "Español",
      "Director’s commentary",
    ]);
  });

  test("come from the language when the label says nothing", () => {
    expect(trackNames([track("audio_1", "en"), track("Track 2", "ger"), track("", "ja"), track("und", "pt-BR")])).toEqual([
      "English",
      "German",
      "Japanese",
      "Brazilian Portuguese",
    ]);
  });

  test("turn bare codes into words", () => {
    expect(trackNames([track("eng"), track("fr", "fr"), track("es-419")])).toEqual([
      "English",
      "French",
      "Latin American Spanish",
    ]);
  });

  test("are never the same twice, and never empty", () => {
    expect(trackNames([track("English", "en"), track("English", "en"), track("audio_3"), track("", "xx")])).toEqual([
      "English",
      "English 2",
      "Track 3",
      "Track 4",
    ]);
  });
});

describe("the track closest to an earlier choice", () => {
  const tracks = [track("audio_1", "en"), track("audio_2", "spa"), track("Español (España)", "es-ES")];

  test("is in the same language, however that is written", () => {
    expect(closest(tracks, track("English", "eng"))).toBe(0);
    expect(closest(tracks, track("English", "en-US"))).toBe(0);
    expect(closest(tracks, track("English"))).toBe(0);
    expect(closest([track("English")], track("audio_1", "en"))).toBe(0);
  });

  test("is the same kind where there are several", () => {
    expect(closest(tracks, track("Español (España)", "es"))).toBe(2);
    expect(closest(tracks, track("Español", "es-ES"))).toBe(2);
    expect(closest(tracks, track("Español", "es"))).toBe(1);
  });

  test("is none when the language is missing, or nothing was chosen", () => {
    expect(closest(tracks, track("audio_1", "de"))).toBe(-1);
    expect(closest(tracks, null)).toBe(-1);
    expect(closest([], track("English", "en"))).toBe(-1);
  });
});

test("dubbed add-on streams stay available and honor a saved language", () => {
  const turkish = { source: "masoko", label: "RapidVid · Turkish" };
  const original = { source: "cinejoy", label: "Solara" };
  const pt = { source: "kydra", label: "Poseidon · Portuguese" };
  const english = { source: "plavio", label: "MultiMovies · English" };
  const streams = [turkish, original, pt, english];
  expect(playbackOrder(streams, null)).toEqual([original, english, turkish, pt]);
  expect(playbackOrder(streams, track("Português", "pt-BR"))).toEqual([pt, original, english, turkish]);
  const dual = { source: "masoko", label: "RapidVid · Turkish / English" };
  expect(playbackOrder([dual, original], null)).toEqual([original, dual]);
  expect(playbackOrder([original, dual], track("English", "en"))).toEqual([dual, original]);
  const uhd = { source: "punkflix", label: "HLS · English" };
  expect(playbackOrder([original, uhd, english], track("English", "en"))).toEqual([uhd, english, original]);
  expect(streams[0]).toBe(turkish);
});

test("language priority works across providers, regional codes, and multi-audio sources", () => {
  const streams = [
    { label: "Mixed", audioLanguages: ["de", "en"] },
    { label: "Original" },
    { label: "Spanish subtitles" },
    { label: "Any · Español" },
    { label: "HLS", audioLanguages: ["eng", "spa"] },
  ];
  expect(playbackOrder(streams, track("", "es_MX")).map(s => s.label)).toEqual([
    "Any · Español", "HLS", "Original", "Spanish subtitles", "Mixed",
  ]);
  expect(closest([track("Español (España)")], track("", "spa"))).toBe(0);
});
