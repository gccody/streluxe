import { languageNames } from "#shared/languages";

const root = globalThis as unknown as Record<string, unknown>;

// "This visit" is as long as the app runs, so it asks who's watching after a fresh start, like a new tab.
if (!root.sessionStorage) {
  const values = new Map<string, string>();
  root.sessionStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, String(value)),
    removeItem: (key: string) => void values.delete(key),
  };
}

// Hermes has no Intl.DisplayNames, which names the languages of sound and subtitles.
if (!("DisplayNames" in Intl)) {
  Object.defineProperty(Intl, "DisplayNames", {
    value: class DisplayNames {
      of(code: string): string | undefined {
        return languageNames[code.split("-")[0]!.toLowerCase()];
      }
    },
  });
}
