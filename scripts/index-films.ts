// Refresh manually. Keep the build offline and avoid sending unrelated watches to Wikidata.
const query = `SELECT DISTINCT ?id ?video ?archive ?minutes WHERE {
  ?film wdt:P4947 ?id ; p:P10 ?statement .
  ?statement pq:P3831 wd:Q89347362 ; ps:P10 ?video .
  OPTIONAL {
    ?film wdt:P724 ?archive ; p:P2047/psv:P2047 ?duration .
    ?duration wikibase:quantityUnit wd:Q7727 ; wikibase:quantityAmount ?minutes .
  }
}`;
const params = new URLSearchParams({ query, format: "json" });
const response = await fetch("https://query.wikidata.org/sparql?" + params, {
  headers: { "User-Agent": "Streluxe/0.1 (https://github.com/gccody/streluxe)" },
});
if (!response.ok) throw new Error("Wikidata HTTP " + response.status);
type Row = Record<string, { value: string }>;
const { results } = await response.json() as { results: { bindings: Row[] } };
const films: Record<number, { commons: string; archive?: string; minutes?: number }> = {};
// Use stable choices for films with several full copies.
for (const row of results.bindings.sort((a, b) =>
  a.video.value.localeCompare(b.video.value) ||
  (a.archive?.value ?? "").localeCompare(b.archive?.value ?? "") ||
  Number(b.minutes?.value) - Number(a.minutes?.value)
)) {
  const id = Number(row.id.value);
  const file = decodeURIComponent(new URL(row.video.value).pathname.split("/").pop()!);
  if (!Number.isSafeInteger(id) || id <= 0 || !/\.webm$/i.test(file) || films[id]) continue;
  const archive = row.archive?.value;
  const minutes = Number(row.minutes?.value);
  films[id] = { commons: file };
  if (/^[\w][\w.-]+$/.test(archive ?? "") && minutes > 0) {
    films[id] = { commons: file, archive, minutes };
  }
}
const count = Object.keys(films).length;
if (!count) throw new Error("No full films found");
const lines = Object.entries(films).map(([id, item]) => `  "${id}": ${JSON.stringify(item)}`);
await Bun.write(new URL("../worker/films.json", import.meta.url), "{\n" + lines.join(",\n") + "\n}\n");
console.log(count, "Commons films,", Object.values(films).filter(f => f.archive).length, "Archive links");
