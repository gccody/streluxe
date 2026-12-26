<p align="center">
  <img src="assets/icon.svg" width="72" height="72" alt="Streluxe icon">
</p>

# Streluxe

A fast, Netflix-style movie and TV catalog written in **TypeScript** and built on
**Cloudflare serverless**: a single Cloudflare Worker serves a small API, the site's static
frontend (Cloudflare Workers Static Assets), a D1-backed stream metadata store and a signed
stream proxy. The frontend is bundled with **Bun** and uses no UI framework; the player and
hls.js are only loaded when someone is about to press Play.

Streluxe uses TMDB for catalog metadata when a free API key is configured (and falls back to a
curated demo catalog otherwise). When you press **Play**, the Worker resolves streams from the
configured sources, probes their quality, stores the metadata in D1, and serves the stream
through the Worker so the browser can play HLS and direct video with the required headers.
**4K streams are always preferred over lower-quality streams.**

## Features

- **Netflix-style browsing** — full-bleed hero with title logos, a thumbnail picker and a slideshow
  that can be paused, poster and landscape rows with arrow controls, cards that expand into a
  preview on hover, a ranked "Trending Now" Top 10 row, a New & Popular feed, and a page of its own
  for every row and genre.
- **Lit by the artwork** — the page and the title dialog take their background glow from the
  strongest colour in the title on screen, and a card's artwork travels into the dialog and the
  player (View Transitions, where the browser has them).
- **Title dialog** — backdrop, metadata, genres, tagline, overview, cast, trailer, ratings, an
  episode board with your progress, "More like this" and "Where to watch" providers for the
  visitor's region. Every title and episode has its own address, so it can be shared, opened in a
  new tab and closed with the Back button.
- **Personal without accounts** — Continue Watching, My List, thumbs up and down, match percentages,
  "Top Picks for You" and "Because you watched…" rows, recent searches and up to five profiles. All
  of it stays in the visitor's browser (`localStorage`).
- **A full player** — picks up where you left off, counts down to the next episode, asks "Still
  watching?", and has panels for episodes, audio and subtitles, speed, quality and sources, picture
  in picture, media keys, touch gestures and keyboard shortcuts (press `?` for the list). Languages
  chosen once carry over to every title that has them.
- **Real playback from all configured sources** — cataloged list items in D1 play immediately
  without waiting for a probe; provider and probed streams are refreshed in the background for the
  next play. Titles not in the catalog are resolved on demand from the built-in providers and
  sites. HLS uses hls.js whenever Media Source Extensions are available (with a native-HLS
  fallback), direct MP4/MKV uses the browser `<video>` element, and if the top stream cannot be
  played by the browser (for example a 4K HEVC MKV in a browser without HEVC) the player
  automatically falls back down the quality-sorted list.
- **Best quality first** — HLS master playlists are inspected for their highest resolution and
  filename/label quality is parsed; streams are sorted 4K → 1440p → 1080p → 720p → SD, with 4K
  badges highlighted in the player and source list.
- **All source types**:
  - 9 built-in embed providers: `cno`, `mapple`, `punkflix`, `vidrock`, `vidrift`, `braflix`,
    `cinemaos`, `vixsrc`, `vidsrcbuzz`
  - 5 third-party add-on/direct providers documented under [additional third-party sources](docs/stream-sources.md#additional-third-party-sources):
    `masoko` (WebStreamr Masoko: AllMovieLand, FilmiZip/AbStream, RapidVid Turkish, Vidara/Vidsonic German),
    `fenixflix` (Portuguese dubbed/subtitled movies and episodes), `kydra` (Kratos MP4, Poseidon/Atena HLS),
    `plavio` (MultiMovies, CineJoy · Nebula, MoviesBazar) and `cinejoy` (Solara direct by IMDb ID)
  - 3 indexed film providers, `commons`, `archive` and `blender`, queried only for matching TMDB movie IDs
  - 3 optional [browser providers](docs/stream-sources.md#optional-browser-providers) available with a separate Chromium resolver, `vidcore`, `vidnest` and `viduki`
  - Site backends: Ployan (`fmoviess`, `soap2dayhd`, `123moviesfree`, `yesmovies`) and `goojara`
  - Configurable list sources: `index` (directory listings), `m3u`, `static` and `html`
- **Signed stream proxy** — playlists are rewritten through `/api/stream/:id` with signed URLs, so
  HLS variants, segments and encryption keys work despite CORS and host-specific `Referer`/`Origin`
  requirements. Direct files support Range requests (seeking).
- **D1 metadata database** — resolved stream metadata (URL, headers, quality, format, size,
  bandwidth, timestamps), resolve state, list sources/items and scan status are stored in
  Cloudflare D1. A Cron Trigger rescans every enabled list source every 6 hours, and resolved
  streams are reused for 1 day (configurable) before refreshing in the background.
- **Search and browse** — live results while typing, by title or genre, and Movies and TV Shows
  pages with genre filters and sorting.
- **Serverless by design** — no servers to manage; the Worker proxies TMDB and sources, hides all
  upstream secrets, and caches TMDB responses at the edge with the Cache API.
- **Responsive and accessible** — phone layout with a bottom tab bar, everything within reach of the
  keyboard (arrow keys move between cards the way they lie on screen), visible focus, screen reader
  labels, reduced motion support, and clear messages when something is empty, broken or offline.

## Tech stack

| Layer | Choice |
| --- | --- |
| Language | TypeScript (strict) |
| Runtime / package manager / bundler / tests | Bun |
| Serverless platform | Cloudflare Workers + Static Assets + D1 + Cache API |
| Frontend | TypeScript + hand-written CSS + hls.js |
| Metadata | TMDB API v3/v4 (optional; demo fallback built in) |
| Stream sources | 17 default providers + 3 optional browser providers + Ployan/Goojara + index/M3U/static/HTML lists |
| Local dev tooling | Wrangler |

## Quick start

```bash
bun install
bun run db:migrate:local
bun run dev
```

`bun run db:migrate:local` creates the D1 schema in the local Wrangler database. `bun run dev`
builds the frontend into `dist/` and starts Wrangler locally, usually at
<http://localhost:8787>.

The demo catalog works without a TMDB key, and playback still resolves the demo titles' TMDB ids
through the sources. For live TMDB catalog data:

```bash
cp .dev.vars.example .dev.vars
# edit .dev.vars and set TMDB_READ_TOKEN (v4) or TMDB_API_KEY (v3)
bun run dev
```

You can get a free key from [themoviedb.org](https://www.themoviedb.org/settings/api).

For production, apply the D1 migration remotely and add secrets to the Worker:

```bash
bun run db:migrate
bunx wrangler secret put TMDB_READ_TOKEN
bunx wrangler secret put STREAM_PROXY_SECRET   # optional but recommended
bunx wrangler secret put ADMIN_TOKEN           # recommended: protects the sources API
bun run deploy
```

After that first setup, every push to `main` deploys automatically:
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) type-checks, tests, builds, applies
pending D1 migrations and deploys the Worker. If any step fails, the Worker is not deployed. It
needs two GitHub Actions secrets: `CLOUDFLARE_API_TOKEN` (Workers Scripts: Edit, D1: Edit) and
`CLOUDFLARE_ACCOUNT_ID`.

`TMDB_READ_TOKEN` and `TMDB_API_KEY` are optional. `TMDB_REGION` (for example `US`, `GB`, `CA`)
overrides the default region only when Cloudflare does not report the visitor's country.

## Scripts

| Command | What it does |
| --- | --- |
| `bun run dev` | Build `dist/` and run `wrangler dev` locally |
| `bun run build` | Bundle the frontend with Bun into hashed files and copy static assets to `dist/` |
| `bun run db:migrate:local` | Apply D1 migrations to the local database |
| `bun run db:migrate` | Apply D1 migrations to the remote database |
| `bun run test` | Run the Bun test suite |
| `bun run typecheck` | Type-check worker and frontend separately with `tsc --noEmit` |
| `bun run deploy` | Build and deploy the Worker + static assets to Cloudflare |

## Project layout

```
worker/
  index.ts      Worker fetch handler: API routes, caching, TMDB, sources admin, stream proxy
  tmdb.ts       TMDB client + normalization for summaries, lists and details
  demo.ts       Built-in demo catalog used when no TMDB key is configured
  providers.ts  Provider registry, embed resolvers, WebStreamr Masoko and optional browser providers
  films.ts      Wikimedia Commons, Internet Archive and Blender Open Movies
  films.json    TMDB to full-film mappings from Wikidata (refresh with bun scripts/index-films.ts)
  sites.ts      Ployan network (fmoviess/soap2dayhd/123moviesfree/yesmovies) and Goojara backends
  lists.ts      Configurable list sources: index crawler, M3U, static, HTML (linkedom)
  streams.ts    Resolution orchestration, probing/quality detection, D1 storage, HLS rewriting/proxy
  crypto.ts     AES-GCM, PBKDF2, HMAC, base64url, sync SHA-256 for mapple proof-of-work
  http.ts       Browser-like HTTP headers, cookie jar, timeouts and retries
  env.ts        Worker bindings (ASSETS, DB, TMDB secrets, proxy/admin secrets)
shared/
  types.ts      Types shared by the Worker and frontend
src/
  index.html    App shell (header, hero, content, footer, dialog root, player root, toast)
  main.ts       Page state, loading, actions and events; ties the other modules together
  router.ts     Addresses and history, with the title dialog and the player on top of a page
  store.ts      Profiles, My List, ratings, watch progress, searches, preferences (localStorage)
  catalog.ts    Known titles, rows, genres, sorting, taste matching and similar titles
  api.ts        API client, details cache and error messages
  hero.ts       Slideshow of featured titles
  cards.ts      Cards, rows, grids and the feed, with their loading placeholders
  pages.ts      Markup of each page below the header
  dialog.ts     Title dialog: details, episodes, similar titles, providers and cast
  episodes.ts   Episode board, shared by the title dialog and the player
  player.ts     Full-screen player: stream loading, HLS.js/direct playback, controls, panels
  subtitles.ts  Turns text tracks on and off and draws them
  tracks.ts     Names for audio and subtitle tracks, and which one fits an earlier choice
  preview.ts    Hover preview that a card expands into
  popups.ts     Profile editor and list of keyboard shortcuts
  trailer.ts    Trailer player
  keyboard.ts   Arrow keys between cards
  transition.ts View Transitions between pages, the title dialog and the player
  ambient.ts    Samples artwork colour for the page glow; keeps dark title logos readable
  ui.ts         Safe HTML rendering helpers
  icons.ts      Icons
  styles/       CSS by area: base, header, hero, rows, pages, dialog, player, motion and contrast
  manifest.webmanifest  Lets the site be installed as an app
scripts/
  build.ts      Bun.build frontend bundler, hashed file names, cache headers + static file copy
migrations/
  0001_init.sql D1 schema: streams, resolve_state, list_sources, list_items, list_scans
tests/
  *.test.ts     Bun unit/API tests for the Worker, and for the router, store and catalog
assets/         App icon as SVG and PNG
assets/fonts/   Archivo variable font (SIL Open Font License), self-hosted
wrangler.jsonc  Cloudflare Worker + Static Assets + D1 + SPA fallback config
docs/stream-sources.md  Full notes on how the configured sources work
```

## API

| Endpoint | Description |
| --- | --- |
| `GET /api/config` | `{ configured, source, region, providers }` |
| `GET /api/providers` | Built-in stream providers and display names |
| `GET /api/home` | Hero titles plus catalog rows |
| `GET /api/search?q=...` | Movies and TV matching a query |
| `GET /api/title/:mediaType/:id` | Full detail: metadata, cast, seasons, trailer, watch providers |
| `GET /api/watch/:mediaType/:id` | Resolve/retrieve streams from all sources and store metadata in D1 |
| `GET /api/stream/:id` | Signed stream proxy (rewrites HLS playlists; forwards Range for direct files) |
| `GET /api/sources` | List configured `index` / `m3u` / `static` / `html` list sources |
| `POST /api/sources` | Create or update a list source (JSON body) |
| `DELETE /api/sources/:id` | Remove a list source |
| `POST /api/sources/:id/refresh` | Force a rescan of one list source |

`/api/watch` accepts `title`, `year`, `runtime` hints from the UI (the Worker also falls back to
TMDB/demo metadata), `season`/`episode` for TV, and `refresh=1` to force re-resolution.
`region=XX` can be passed to `home`, `search`, `title` and `watch`.

### How playback resolution works

1. **Instant catalog playback.** Before touching any network source, the Worker matches the
   title against `list_items` already scanned into D1 and returns those streams immediately
   (without probing) so playback can start right away. A fresh `resolve_state` row is returned
   immediately as before; stale resolved rows are also served while they refresh.
2. **Background check and provider refresh.** After the response is sent, the Worker queries the
   built-in providers, Ployan sites, Goojara and the cached list items, probes the candidates to
   check quality and dead links, and updates D1 and `resolve_state` for the next play. This runs
   via `waitUntil` in a separate signed internal Worker invocation
   (`POST /api/internal/probe`) when possible, with a local quality-prioritised fallback.
3. **On-demand fallback.** If a title is neither in the catalog nor has any resolved rows, the
   Worker resolves all sources concurrently as before. Each source has a 15-second budget so one
   slow site cannot block playback. Up to 36 candidates are probed.
4. Every candidate is probed: HLS playlists are fetched and inspected for resolution/bandwidth
   (master variants), direct files are checked with a `Range: bytes=0-0` request (extension-less
   URLs that return an HLS content type are detected as HLS too). Previews shorter than 60% of
   the runtime are rejected.
5. Probed streams are sorted by quality (4K/2160 → 1440 → 1080 → 720 → 480 → unknown), then
   height/bandwidth. The browser player auto-selects the first (best) stream and lists all
   alternatives; when the first stream fails to play, it automatically tries the next one.
6. Stream metadata (source, provider, label, quality, format, upstream URL, headers, size,
   duration, bandwidth, dimensions) is saved in D1. Background refreshes upsert rows so stream
   IDs already playing stay valid, and drop links that no longer work. Repeat watches within the
   cache TTL reuse the saved metadata.
7. The player requests `/api/stream/:id`. For HLS, the Worker proxies and rewrites master/media
   playlists (including `URI="..."` attributes for keys, maps and renditions); every variant,
   segment and key request is signed with HMAC and sent upstream with the stored headers.
   PNG-polyglot segments (MPEG-TS wrapped in a PNG `tsDa` chunk by some providers) are unwrapped
   before serving. For direct files, `Range` headers are forwarded so seeking works.

### Configuring list sources

List sources are stored in D1 and can be managed through the API. If `ADMIN_TOKEN` is set,
include `Authorization: Bearer <token>` on every request, including listing.

**Directory index** (nginx/Apache/Caddy autoindex; follows subfolders and matches filenames):

```bash
curl -X POST http://localhost:8787/api/sources \
  -H 'Content-Type: application/json' \
  -d '{"name":"my-server","type":"index","url":"https://files.example.com/videos/","max_depth":4,"headers":{"Authorization":"Basic ..."}}'
```

**M3U playlist:**

```bash
curl -X POST http://localhost:8787/api/sources \
  -H 'Content-Type: application/json' \
  -d '{"name":"my-playlist","type":"m3u","url":"https://example.com/vod.m3u"}'
```

**Static list:**

```bash
curl -X POST http://localhost:8787/api/sources \
  -H 'Content-Type: application/json' \
  -d '{"name":"my-movies","type":"static","config":{"items":[{"title":"Big Buck Bunny (2008)","url":"https://example.com/bbb.mp4"}]}}'
```

**HTML source** (CSS selectors via linkedom; supports `item_selector`, `item_attr`,
`title_selector`, `title_from`, `follow`, `media_selector`, `media_attr`, `media_regex`,
`next_page_selector`, `max_pages`):

```bash
curl -X POST http://localhost:8787/api/sources \
  -H 'Content-Type: application/json' \
  -d '{"name":"some-site","type":"html","url":"https://example.com/videos","config":{"pages":["https://example.com/videos"],"item_selector":"a.card","item_attr":"href","title_selector":".title","follow":true,"media_selector":"video source[src]","media_attr":"src"}}'
```

List items are rescanned every 6 hours by the Cron Trigger in `wrangler.jsonc` (and a new or
updated source is scanned immediately in the background; `POST /api/sources/:id/refresh` forces a
rescan) and stored in `list_scans`/`list_items`. Playback reads only the D1 catalog, never crawling
a source synchronously. Titles match by normalized name and, for TV, by `S01E02`/`1x02` markers;
quality is read from the filename/URL where possible. Each scan is bounded to 35 fetches per
source to respect the Workers subrequest limit; very large indexes may need a refresh on demand.

### D1 schema

- `streams` — one row per playable stream candidate, keyed by `media_key` (`movie:<tmdb>` or
  `tv:<tmdb>:<season>:<episode>`), with quality, format, URL, headers JSON, size/duration/
  dimensions/bandwidth and timestamps.
- `resolve_state` — last resolution time, expiry, status and error list per media key.
- `list_sources` — configured list sources (type, URL, headers, depth, JSON config, enabled).
- `list_items` — scanned items from list sources with quality and headers.
- `list_scans` — scan timestamp, item count and last scan error per source.

### Caching

- TMDB `/api/home` — Edge Cache API, 10 minutes; `/api/search` 5 minutes; `/api/title` 1 hour.
- Watch resolution — D1 `resolve_state`, default 1 day
  (`STREAM_CACHE_TTL_SECONDS`, max 86400), empty results cached 5 minutes; `refresh=1` bypasses the cache.
- Stream proxy — proxied playlists are cached 30 seconds, HLS segments 10 minutes, direct
  files 60 seconds (in the browser/edge response headers).

## Cloudflare architecture

- **Worker** (`worker/index.ts`) — API routing, region selection, edge caching, TMDB proxy,
  source resolution, HLS rewriting, stream proxying and the scheduled list-source scan.
- **Static Assets** (`dist/`) — prebuilt HTML, icons, fonts, and hashed CSS and ES modules in
  `static/`, which browsers may keep for good (`_headers`).
- **D1** (`streluxe-db`) — stream metadata, resolve state and list sources/items.
- **Cron Trigger** (`0 */6 * * *`) — rescans every enabled list source into D1.
- **Cache API** (`caches.default`) — avoids re-fetching TMDB rows/searches/details.
- **Secrets** — `TMDB_READ_TOKEN`/`TMDB_API_KEY`, optional `STREAM_PROXY_SECRET` and
  `ADMIN_TOKEN` via `wrangler secret put` (or `.dev.vars` locally).

## Streaming sources

Streluxe is a catalog, discovery layer and player. Metadata and watch-provider availability come
from TMDB (provider data from JustWatch). When you press Play it resolves streams from the
built-in providers, site backends and your configured list sources. See
[`docs/stream-sources.md`](docs/stream-sources.md) for the full source reference.
