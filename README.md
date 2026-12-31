<p align="center">
  <img src="assets/icon.svg" width="72" height="72" alt="Streluxe icon">
</p>

# Streluxe

A fast, Netflix-style movie and TV catalog written in **TypeScript** and built on
**Cloudflare serverless**: a single Cloudflare Worker serves a small API, the site's static
frontend (Cloudflare Workers Static Assets), a D1-backed stream metadata store and a signed
stream proxy. The **React** frontend is bundled with **Bun**. The player and hls.js are only loaded when someone is about to press Play.

Streluxe uses TMDB for catalog metadata when a free API key is configured (and falls back to a
curated demo catalog otherwise). When you press **Play**, the Worker resolves streams from the
configured sources, probes their quality, stores the metadata in D1, and serves the stream
through the Worker so the browser can play HLS and direct video with the required headers.
Automatic playback favors compatible streams. Enable **Prefer highest quality** in Settings to wait for ranked results.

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
- **Invite-only accounts** — Continue Watching, My List, thumbs up and down, match percentages,
  "Top Picks for You" and "Because you watched…" rows, recent searches and up to five profiles. These sync through D1, separately for each account.
- **Find something to watch** — filter the loaded catalog or search results by genre, year,
  original language, rating and runtime. Unknown runtimes are excluded when a runtime filter
  is active. Follow a cast or director link to a filmography, or a movie’s collection link
  to the franchise in release order. Recommendations combine related TMDB titles with the
  local catalog, account for recent viewing and exclude thumbs-down ratings.
- **Upcoming episodes** — open New & Popular → Upcoming episodes for the next scheduled
  episode of each series in My List or watch history. Dates and credits depend on TMDB.
- **TV mode** — enable in Settings → Playback, or open `/?tv=1`. Use arrows to move,
  OK to choose, and Back to leave a screen. The setting stays on this device. Use `/?tv=0`
  to switch back. Standard player shortcuts are still available.
- **Playback health** — Settings shows the owner seven days of aggregate D1 counts by
  source. Startup is measured from player load to the playing event. Source retries count
  individually, and buffering events exclude seeks. The Worker also times cached and uncached
  lookups. Client reports are best effort. No account, title, URL or session IDs are stored
  in the metrics table. The scheduled job prunes expired days.
- **A full player** — picks up where you left off, counts down to the next episode, asks "Still
  watching?", and has panels for episodes, audio and subtitles, speed, quality and sources, picture
  in picture, media keys, touch gestures and keyboard shortcuts (press `?` for the list). Languages
  chosen once carry over to every title that has them.
- **Language preferences** — a saved audio choice takes priority, followed by the device language
  when no choice is saved. Players put sources with matching audio first and retain other sources
  for fallback. A Spanish device can use Spanish, Latin American Spanish or a multilingual stream
  with a Spanish track. Providers that omit audio metadata may only reveal their tracks after playback starts.
- **Online subtitles** — when a stream opens, the Worker looks for the movie or exact episode in
  the OpenSubtitles directory via Stremio. It uses the IMDb ID from TMDB or Cno and sends the
  season and episode for TV. The directory is cached for an hour. Only the selected file is
  downloaded. Availability and synchronization vary by release. Embedded tracks remain available
  if the lookup fails. Apply migration `0008_audio_languages.sql` before upgrading the Worker.
- **Real playback from all configured sources** — cataloged list items in D1 play immediately
  without waiting for a probe; provider and probed streams are refreshed in the background for the
  next play. Titles not in the catalog are resolved on demand from the built-in providers and
  sites. HLS uses hls.js whenever Media Source Extensions are available (with a native-HLS
  fallback), direct MP4/MKV uses the browser `<video>` element, and if the top stream cannot be
  played by the browser (for example a 4K HEVC MKV in a browser without HEVC) the player
  automatically falls back down the quality-sorted list.
- **Quality detection** — HLS master playlists are inspected for their highest resolution and
  filename/label quality is parsed; streams are sorted 4K → 1440p → 1080p → 720p → SD, with 4K
  badges highlighted in the player and source list. Widescreen 4K renditions such as
  3840×1600 retain their actual dimensions and count as 4K.
- **All source types**:
  - 9 built-in embed providers: `cno`, `mapple`, `punkflix`, `vidrock`, `vidrift`, `braflix`,
    `cinemaos`, `vixsrc`, `vidsrcbuzz`
  - 6 third-party add-on/direct providers documented under [additional third-party sources](docs/stream-sources.md#additional-third-party-sources):
    `masoko` (WebStreamr Masoko: AllMovieLand, FilmiZip/AbStream, RapidVid with optional English audio, Vidara/Vidsonic German),
    `fenixflix` (Portuguese dubbed/subtitled movies and episodes, including Atlas 4K movies), `kydra` (Kratos MP4, Poseidon/Atena HLS),
    `plavio` (MultiMovies, CineJoy · Nebula, MoviesBazar, FrameXTV 4K movies and 4KHDHub HEVC episodes),
    `cinejoy` (Solara direct by IMDb ID) and `sootio` (additional Internet Archive movies found by IMDb ID)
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

## Personal viewing

- Choose **Lists** on a title to create a named watchlist or add it to several lists. Open **My List**
  to manage them. Each nonempty list has its own Home row and contributes to recommendations.
  **Settings → Customize Home** moves and hides rows for the current profile.
- **Play something** starts a suggestion. **Resume from another device** fetches the latest saved
  progress for this profile and opens the most recently updated unfinished title. Pause on the first
  device before switching. This does not remotely stop the first player.
- Save a series to any list to see an in-app Home alert for its latest TMDB episode within 14 days of
  airing. Watching it to completion or dismissing the alert clears it for this profile.
- **Skip recap**, **Skip intro** and **Skip credits** appear when the player has timestamps.
  Select a button to skip that section. A break between credit sections lets you watch the scene in
  between. When a following episode is available, the player offers **Next episode** during the final
  credits. Web and mobile keep their usual countdown when credit times are missing. When casting,
  use the skip button in the sender's playback dialog.
- The player sends the TMDB ID, episode numbers and runtime directly to
  [TheIntroDB](https://theintrodb.org/docs). If credits or a TV intro are missing, the site looks
  up the IMDb ID through TMDB (Cno in demo mode) and asks [IntroDB](https://api.introdb.app/) for
  missing sections. Neither service gets the video, stream URL or Streluxe credentials. Playback
  starts independently of these lookups. Timestamps are community contributions and may differ by cut.
- **Skip times** in the web player overrides automatic times for the current episode or film.
  For example, `15, 85, 2500` makes Skip intro available from 15 until 85 seconds and Skip credits
  available from 2500 seconds. Use `0, 0, 0` to restore automatic times. The phone player can mark the current position.
  Autoplay prepares the next released episode in the final 90 seconds.
- Changes made during an outage are queued on this device and retried on reconnect or your next
  signed-in visit. Leave device storage enabled. The queue can contain list, search and history data.
  Independent edits merge by title, episode or preference. For conflicting playheads the latest
  update wins, including a rewind. Signing out normally waits for the queue to drain.

### Parental controls

Create a separate child profile. From an adult profile on the website, put approved movies and
shows in My List. In **Settings → Parental controls**, pick the child profile, set a 4–8 digit
household PIN and approve the list. Approval covers every episode of a show. Repeat to replace
the snapshot or use the PIN to disable controls. Keep a copy of the PIN in a password manager.
After five attempts the server limits further attempts until the five-minute window expires.

The Worker checks playback and proxy access. One child profile can watch the approved titles
without the PIN. Other profiles share the PIN. Permissions apply to the signed-in session, including
other tabs. Switch to the child profile before handing over a device. Catalog information, artwork
and external trailers are still visible. Existing offline copies cannot receive a policy update until
the device reconnects. Remove downloads before handing over an offline device.

### Playback health

Automatic selection uses recent device results, the last successful source for a series, and
seven-day platform statistics once a source has five attempts. The owner dashboard separates
web, iOS and Android. It shows estimated median and p95 startup times in 250 ms buckets, fallback
success, buffering seconds per playback hour and daily trends. A warning appears when the latest
sample day's start rate drops at least 20 percentage points below earlier days, with five attempts
in each group. Pre-migration samples have no platform or percentile data.
See [playback targets and troubleshooting](docs/playback.md) for the thresholds and sample sizes.

## Tech stack

| Layer | Choice |
| --- | --- |
| Language | TypeScript (strict) |
| Runtime / package manager / bundler / tests | Bun |
| Serverless platform | Cloudflare Workers + Static Assets + D1 + Cache API |
| Frontend | React 19 + TypeScript + hand-written CSS + hls.js |
| Metadata | TMDB API v3/v4 (optional; demo fallback built in) |
| Stream sources | 18 default providers + 3 optional browser providers + Ployan/Goojara + index/M3U/static/HTML lists |
| Local dev tooling | Wrangler |

## Quick start

```bash
bun install
bun run db:migrate:local
bun run owner http://localhost:8787
bun run dev
```

`bun run db:migrate:local` creates the D1 schema in the local Wrangler database. `bun run dev`
builds the frontend into `dist/` and starts Wrangler locally, usually at
<http://localhost:8787>. Editing files in `src/`, `shared/` or `assets/` rebuilds the frontend and reloads the browser. Run `bun run check` before submitting changes.

Open the private owner link printed by the command on the same host and port as the dev server.
Click **Accept invitation** and save the generated sign-in key in a password manager.
Run the owner command only once per database. For recovery, see below.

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
bunx wrangler secret put ADMIN_TOKEN           # required only to enable source administration
bun run deploy
# Use your real HTTPS origin, without a trailing slash.
bun run owner https://your-site.example --remote
```

### Account access and recovery

- There is no public registration or first-visitor setup. Until you create the owner through D1,
  everyone sees the sign-in screen. Keep the owner link private. Never paste it into logs or issues.
- In **Settings → Members**, enter a name and choose **Create invite**. Send the displayed link
  privately to that person. Whoever claims it gets the account. It expires in 24 hours and works once.
  The invitation travels in the URL fragment and is removed from the address bar on opening.
- Each member receives a random sign-in key once. Paste it into the sign-in form on other devices.
  D1 stores digests of keys, invitations and session tokens. A session lasts 30 days.
- To sign in on the web, Android TV, Apple TV or Roku, choose **Sign in with your phone**.
  In the signed-in mobile app, open **Settings → Sign in a TV or browser**. Scan the QR
  or type the ten characters. Check the device and code before approving. Only approve
  a screen you control. Codes expire in three minutes and work once on the requesting device.
  Both devices must use the same site. Family accounts require parent access to approve,
  and the new session starts in child mode.
- **Revoke** disables access and signs the member out everywhere. **New link** invalidates the old key,
  sessions and any outstanding invitation. Both retain profiles and history.
- If you lose the owner key or the owner link expires, repeat the original owner command with
  `--reset`. Include `--remote` for production. This invalidates all owner sessions and the old key.
- Profiles are separate viewing preferences within one account. They share access. The selected profile
  stays in the current tab. Lists, ratings, history, preferences and searches sync at startup and when
  returning to the tab. Concurrent edits to the same field can require a reload. A warning appears
  if a save fails. Existing pre-account browser data stays on the device and is never assigned
  automatically to whoever signs in first.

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
| `bun run dev` | Run Wrangler with frontend rebuilds, source maps and live reload |
| `bun run check` | Type-check, run tests and build production assets |
| `bun run build` | Bundle the frontend with Bun into hashed files and copy static assets to `dist/` |
| `bun run db:migrate:local` | Apply D1 migrations to the local database |
| `bun run db:migrate` | Apply D1 migrations to the remote database |
| `bun run test` | Run the Bun test suite |
| `bun run typecheck` | Type-check worker and frontend separately with `tsc --noEmit` |
| `bun run deploy` | Build and deploy the Worker + static assets to Cloudflare |

## Project layout

```
worker/
  metrics.ts    Daily playback and resolution aggregates
  accounts.ts   Invitations, member access, sessions and viewer data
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
  index.html    Document metadata, preload hints and mount points
  app/
    entry.tsx   Invitation, login and account initialization
    main.tsx    Navigation, focus, search and shared actions
    App.tsx     Header, page layout, hero and footer
    pageView.tsx  Maps route and loading state to React components
    ambient.ts, keyboard.ts, transition.ts  Browser effects
  core/         Router, API client, catalog selectors and per-profile sync
  components/   Reusable cards, rows, title actions, episode board and slideshow
  pages/        Catalog, search, profiles and settings
  overlays/     Title details, hover preview, native dialogs and trailers
  player/       Controller, playback lifecycle, transport, resolution, panels, gestures, progress and tracks
  styles/       CSS by area, imported by styles/index.css
  manifest.webmanifest  Lets the site be installed as an app
scripts/
  build.ts      Bun.build frontend bundler, hashed file names, cache headers + static file copy
migrations/
  0001_init.sql D1 schema for streams and sources
  0002_accounts.sql Invite-only accounts, sessions and viewer data
  0003_metrics.sql Aggregate playback metrics
  0004_playback.sql Player platform, startup buckets and elapsed time
  0005_family.sql Household protection and session permissions
tests/
  *.test.ts     Worker, router, store and catalog tests
  frontend.test.tsx  React rendering and interaction markup tests
mobile/         App for iOS and Android with its own player (separate dependencies, see its README)
assets/         App icon as SVG and PNG
assets/fonts/   Archivo variable font (SIL Open Font License), self-hosted
wrangler.jsonc  Cloudflare Worker + Static Assets + D1 + SPA fallback config
docs/stream-sources.md  Full notes on how the configured sources work
```

## Mobile app

[`mobile/`](mobile/README.md) holds an Expo app for iOS and Android. It signs in to your site and has its own mpv-based
player, for formats phones can't play by themselves, with Picture in Picture. Use [Downloads](mobile/README.md#downloads)
to save direct files, manage transfers and sync progress after offline viewing.

## Watch on TV

In the web player, choose **Play on TV** for AirPlay or Google Cast. The TV needs network
access to your site and support for the selected format. See [casting and remote controls](docs/casting.md).

**Android TV** uses the same APK as the [mobile app](mobile/README.md). Build for the TV’s CPU
architecture and launch **Streluxe TV** from the TV launcher. Enter your site's HTTPS origin,
choose **Open Streluxe**, then sign in. The TV uses the system WebView and the website's player.
Use the directional pad and OK to browse. Back returns from Home to the site picker.
Sign out in Settings before leaving a shared TV.

**Apple TV** has a [separate SwiftUI project](tv/apple/README.md) for tvOS 17 and later.
It supports browsing, search, episode selection and AVKit playback for HLS and MP4.
Apple TV and Roku share profile history with web and mobile. Both use child access when family controls are enabled.

**Roku** has a [native SceneGraph channel](tv/roku/README.md). Run
`tv/roku/tools/package.sh` to build a sideloadable ZIP. Sign in with your phone or a Streluxe
key, browse the same rows as on the website or press ✱ to search, then select a movie or an
episode to play.

## Browser tests

`bun run test:e2e` uses Node, Playwright with Chromium, and FFmpeg with libvpx. Provide an existing
Playwright package on the Node module path (`NODE_PATH`) and optionally a Chromium executable in
`CHROMIUM_PATH`. The test creates a temporary Wrangler database, exercises access control,
multi-device sync, search, video fallback, resume and revocation, then removes the test state.
The normal `bun run check` suite requires no browser. Pull requests also run the mobile checks and browser suite.
The synthetic broken-source fallback must reach playback within ten seconds.
Only main can migrate or deploy.

### Live playback benchmark

Use a dedicated member account. Set `STRELUXE_BENCHMARK_KEY` privately in the environment
and run `bun run benchmark https://your-site.example 160 160`. This starts the same silent film twice
in Chromium and prints lookup and click-to-playing milliseconds. The response identifies whether
each lookup was cached. The benchmark creates normal playback metrics and signs out afterwards.
It leaves existing cache entries intact.

## API

Catalog, watch and stream routes require the session cookie. Account writes are same-origin JSON
requests. Sign-in and invitation redemption accept a key without a session. TV receivers can
read a single stream using an expiring link issued to a signed-in player.
Source administration is separate and requires the configured bearer token.

| Endpoint | Description |
| --- | --- |
| `POST /api/account/cast` | Send the account and stream IDs to issue a six-hour maximum link, or a null stream to revoke it |
| `GET /api/cast/:ticket/video.:ext` | Read the selected MP4, WebM or HLS stream and its signed resources |
| `GET /api/config` | `{ configured, source, region, providers }` |
| `GET /api/providers` | Built-in stream providers and display names |
| `GET /api/home` | Hero titles plus catalog rows |
| `GET /api/search?q=...` | Movies, TV and people matching a query |
| `GET /api/runtime/:mediaType/:id` | Runtime in minutes, zero when unknown |
| `GET /api/segments/:mediaType/:id` | IntroDB fallback ranges in milliseconds. TV requests require `season` and `episode` |
| `GET /api/person/:id` | Biography and credits |
| `GET /api/collection/:id` | Collection in release order |
| `GET /api/account/metrics` | Owner-only playback statistics |
| `POST /api/account/metric` | Authenticated playback event for a known stream |
| `GET /api/title/:mediaType/:id` | Full detail: metadata, cast, seasons, trailer, watch providers |
| `GET /api/watch/:mediaType/:id` | Resolve/retrieve streams from all sources and store metadata in D1 |
| `GET /api/stream/:id/subtitles.json` | Available subtitle languages and signed file references |
| `GET /api/stream/:id/subtitles/:file.:ext` | Selected track as WebVTT, SRT or timed JSON cues |
| `GET /api/stream/:id` | Signed stream proxy (rewrites HLS playlists; forwards Range for direct files) |
| `GET /api/sources` | List configured `index` / `m3u` / `static` / `html` list sources |
| `POST /api/sources` | Create or update a list source (JSON body) |
| `DELETE /api/sources/:id` | Remove a list source |
| `POST /api/sources/:id/refresh` | Force a rescan of one list source |

`/api/watch` accepts `title`, `year`, `runtime` hints from the UI (the Worker also falls back to
TMDB/demo metadata), `season`/`episode` for TV, and `refresh=1` to force re-resolution.
Pass `language=es-MX` or another locale to rank matching audio first. Non-English requests
wait for provider alternatives when a first offer could miss the preferred language.
With `fast=1`, the Worker can return an early verified offer marked `partial` while the remaining
sources are checked. The player uses `snapshot=1` to retrieve new alternatives from D1 without
starting another lookup. The browser records `streluxe:play-to-playing` in the Performance timeline.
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
   Worker resolves all sources concurrently as before. Sources have a 15-second budget (27 seconds for
   browser providers). Full resolution checks up to 36 candidates remotely or 10 locally.
4. During probing, HLS playlists are fetched and inspected for resolution/bandwidth
   (master variants), direct files are checked with a `Range: bytes=0-0` request (extension-less
   URLs that return an HLS content type are detected as HLS too). Previews shorter than 60% of
   the runtime are rejected.
5. Probed streams are sorted by quality (4K/2160 → 1440 → 1080 → 720 → 480 → unknown), then
   height/bandwidth. The player considers language preferences, browser support, recent failures and
   available bandwidth hints. It automatically tries the next source on failure.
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

List sources are stored in D1 and can be managed through the API. Set `ADMIN_TOKEN` to enable this API and include `Authorization: Bearer <token>` on every request, including listing.

**Directory index** (nginx/Apache/Caddy autoindex; follows subfolders and matches filenames):

```bash
curl -X POST http://localhost:8787/api/sources \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"my-server","type":"index","url":"https://files.example.com/videos/","max_depth":4,"headers":{"Authorization":"Basic ..."}}'
```

**M3U playlist:**

```bash
curl -X POST http://localhost:8787/api/sources \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"my-playlist","type":"m3u","url":"https://example.com/vod.m3u"}'
```

**Static list:**

```bash
curl -X POST http://localhost:8787/api/sources \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"my-movies","type":"static","config":{"items":[{"title":"Big Buck Bunny (2008)","url":"https://example.com/bbb.mp4"}]}}'
```

**HTML source** (CSS selectors via linkedom; supports `item_selector`, `item_attr`,
`title_selector`, `title_from`, `follow`, `media_selector`, `media_attr`, `media_regex`,
`next_page_selector`, `max_pages`):

```bash
curl -X POST http://localhost:8787/api/sources \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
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

- `accounts`, `sessions`, `viewer_data` and `family` store account access, profiles and viewing rules.
- `playback_metrics` and `playback_samples` aggregate lookup and playback results.
- `cast_links` stores one hashed receiver token per casting session with its stream and expiry.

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
- Authenticated catalog and stream responses use `private, no-store`. Internal TMDB caching is separate.

## Cloudflare architecture

- **Worker** (`worker/index.ts`) — API routing, region selection, edge caching, TMDB proxy,
  source resolution, HLS rewriting, stream proxying and the scheduled list-source scan.
- **Static Assets** (`dist/`) — prebuilt HTML, icons, fonts, and hashed CSS and ES modules in
  `static/`, which browsers may keep for good (`_headers`).
- **D1** (`streluxe-db`) — accounts, sessions, viewer data, stream metadata, resolve state and list sources/items.
- **Cron Trigger** (`0 */6 * * *`) — rescans every enabled list source into D1.
- **Cache API** (`caches.default`) — avoids re-fetching TMDB rows/searches/details.
- **Secrets** — `TMDB_READ_TOKEN`/`TMDB_API_KEY`, optional `STREAM_PROXY_SECRET` and
  `ADMIN_TOKEN` via `wrangler secret put` (or `.dev.vars` locally).

## Streaming sources

Streluxe is a catalog, discovery layer and player. Metadata and watch-provider availability come
from TMDB (provider data from JustWatch). When you press Play it resolves streams from the
built-in providers, site backends and your configured list sources. See
[`docs/stream-sources.md`](docs/stream-sources.md) for the full source reference.
